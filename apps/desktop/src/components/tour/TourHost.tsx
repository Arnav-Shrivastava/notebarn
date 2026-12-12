// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Workspace } from '@notebarn/core';
import {
  answerLater,
  answerSkip,
  currentStep,
  launchOffer,
  nextStep,
  offerShown,
  pauseTour,
  previousStep,
  resumeTour,
  STEP_COUNT,
  setSampleWorkspace,
  skipStep,
  startTour,
  TOUR_STEPS,
} from '@notebarn/guide-content';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  toast,
} from '@notebarn/ui';
import * as React from 'react';
import { t } from '../../lib/i18n';
import { ipc, observeIpc } from '../../lib/ipc';
import type { ShortcutDefinition } from '../../lib/shortcuts';
import { installTourController } from '../../lib/tour/controller';
import {
  createTourWorkspace,
  findTourWorkspace,
  goToStepScreen,
  isTourWorkspace,
  restoreCitationStyle,
  showMe,
  type TourBridge,
  watchTour,
} from '../../lib/tour/sampleTour';
import { signalFromCall } from '../../lib/tour/signals';
import {
  patchTourUi,
  tourProgress,
  tourUi,
  useTourProgress,
  useTourUi,
} from '../../lib/tour/store';
import { HelpDialog } from '../help/HelpDialog';
import { ShortcutsSheet } from '../help/ShortcutsSheet';
import { TourCard } from './TourCard';
import { TourFinishedCard } from './TourFinishedCard';
import { TourOfferCard } from './TourOfferCard';

export interface TourHostBridge extends TourBridge {
  switchWorkspace(workspace: Workspace): Promise<void>;
  workspaceAdded(workspace: Workspace): void;
  workspaceRemoved(workspaceId: string): void;
}

interface TourHostProps {
  workspaces: Workspace[];
  activeWorkspace: Workspace | null;
  bridge: TourHostBridge;
  /** True while a screen the tour must wait for (the welcome) is open. */
  blocked: boolean;
  platform: 'macos' | 'windows' | 'linux';
  shortcuts: ShortcutDefinition[];
}

/** Whether any online lookup is switched on, which changes what two of the steps say. */
function useLookupsOn(): boolean {
  const [on, setOn] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    ipc
      .getResolverSettings()
      .then((settings) => live && setOn(Object.values(settings.providerEnabled).some(Boolean)))
      .catch(() => live && setOn(false));
    return () => {
      live = false;
    };
  }, []);
  return on;
}

/** Whether another dialog or menu is open, so that Esc is meant for it and not for the tour. */
function otherLayerOpen(): boolean {
  return Boolean(
    document.querySelector(
      '[role="dialog"][data-state="open"]:not([data-tour-card]):not([data-tour-nonmodal]), [role="menu"], [role="listbox"], [role="alertdialog"]',
    ),
  );
}

/**
 * Runs the tour and the help: offers the tour, makes and enters the sample workspace, shows each
 * step, notices when a step is done, and keeps the person's place. It makes no network request
 * and keeps its place only in this computer's local settings.
 */
export function TourHost({
  workspaces,
  activeWorkspace,
  bridge,
  blocked,
  platform,
  shortcuts,
}: TourHostProps) {
  const progress = useTourProgress();
  const ui = useTourUi();
  const lookupsOn = useLookupsOn();
  const tourWorkspace = findTourWorkspace(workspaces);
  const inSample = Boolean(activeWorkspace && isTourWorkspace(activeWorkspace));
  const running = progress.run === 'running';
  const [announcement, setAnnouncement] = React.useState('');
  const bridgeRef = React.useRef(bridge);
  bridgeRef.current = bridge;
  const stateRef = React.useRef({ workspaces, activeWorkspace, tourWorkspace, inSample });
  stateRef.current = { workspaces, activeWorkspace, tourWorkspace, inSample };

  // The tour learns that something was done from the database calls that finish.
  React.useEffect(() => {
    observeIpc(signalFromCall);
    return () => observeIpc(null);
  }, []);

  // Controls that only show on hover are shown while the tour points at them.
  React.useEffect(() => {
    document.documentElement.toggleAttribute('data-tour-running', running);
    return () => document.documentElement.removeAttribute('data-tour-running');
  }, [running]);

  // Settings was opened beside the tour card: when the tour ends or is closed, it goes too,
  // rather than staying behind as a window that blocks the rest of the app.
  const wasRunning = React.useRef(false);
  React.useEffect(() => {
    if (wasRunning.current && !running) bridge.closeSettings();
    wasRunning.current = running;
  }, [running, bridge]);

  // It only watches while a person is in its own workspace.
  React.useEffect(() => {
    watchTour(running && inSample && activeWorkspace ? activeWorkspace.id : null);
    return () => watchTour(null);
  }, [running, inSample, activeWorkspace]);

  /** Makes the sample workspace if it is not there, or finds it. */
  const ensureSample = React.useCallback(async (): Promise<Workspace> => {
    const existing = stateRef.current.tourWorkspace;
    if (existing) return existing;
    const made = await createTourWorkspace();
    bridgeRef.current.workspaceAdded(made);
    return made;
  }, []);

  const enterSample = React.useCallback(async (): Promise<Workspace> => {
    const { activeWorkspace: from } = stateRef.current;
    if (from && !isTourWorkspace(from)) patchTourUi({ returnWorkspaceId: from.id });
    const sample = await ensureSample();
    if (stateRef.current.activeWorkspace?.id !== sample.id) {
      await bridgeRef.current.switchWorkspace(sample);
    }
    return sample;
  }, [ensureSample]);

  const begin = React.useCallback(async () => {
    patchTourUi({ busy: true, problem: null, confirmStart: false });
    try {
      const sample = await enterSample();
      tourProgress.set((p) => startTour(p, sample.id));
      patchTourUi({ offer: null, finished: false, help: false, guide: null });
    } catch (error) {
      console.error('Could not set up the tour workspace:', error);
      patchTourUi({ problem: t('tour.setup_failed') });
    } finally {
      patchTourUi({ busy: false });
    }
  }, [enterSample]);

  /** Whether the person has work of their own that the tour must stay away from. */
  const hasOwnWork = React.useCallback(async (): Promise<boolean> => {
    for (const workspace of stateRef.current.workspaces) {
      if (isTourWorkspace(workspace)) continue;
      const [items, pages] = await Promise.all([
        ipc.listItems(workspace.id),
        ipc.listPages(workspace.id),
      ]);
      if (items.length > 0 || pages.length > 0) return true;
    }
    return false;
  }, []);

  const startFromHelp = React.useCallback(async () => {
    patchTourUi({ help: false, guide: null });
    if (!stateRef.current.inSample && (await hasOwnWork())) {
      patchTourUi({ confirmStart: true });
      return;
    }
    await begin();
  }, [begin, hasOwnWork]);

  const resume = React.useCallback(async () => {
    patchTourUi({ busy: true, problem: null, help: false, guide: null });
    try {
      const sample = await enterSample();
      tourProgress.set((p) => resumeTour(setSampleWorkspace(p, sample.id)));
    } catch (error) {
      console.error('Could not resume the tour:', error);
      patchTourUi({ problem: t('tour.setup_failed') });
    } finally {
      patchTourUi({ busy: false });
    }
  }, [enterSample]);

  const leaveSample = React.useCallback(async () => {
    const { workspaces: all, activeWorkspace: now } = stateRef.current;
    const wanted = tourUi.get().returnWorkspaceId;
    const target =
      all.find((w) => w.id === wanted && !isTourWorkspace(w)) ??
      all.find((w) => !isTourWorkspace(w));
    if (target && now && isTourWorkspace(now)) await bridgeRef.current.switchWorkspace(target);
  }, []);

  const deleteSample = React.useCallback(async () => {
    const sample = stateRef.current.tourWorkspace;
    if (!sample) return;
    try {
      await leaveSample();
      await ipc.deleteWorkspace(sample.id);
      bridgeRef.current.workspaceRemoved(sample.id);
      restoreCitationStyle();
      tourProgress.set((p) => setSampleWorkspace(pauseTour(p), null));
      patchTourUi({ finished: false, help: false, guide: null });
      toast({ title: t('tour.deleted_title'), description: t('guide.sample.deleted') });
    } catch (error) {
      console.error('Could not delete the sample workspace:', error);
    }
  }, [leaveSample]);

  const restoreSample = React.useCallback(async () => {
    patchTourUi({ busy: true, problem: null, help: false, guide: null });
    try {
      const sample = await enterSample();
      tourProgress.set((p) => setSampleWorkspace(p, sample.id));
    } catch (error) {
      console.error('Could not restore the sample workspace:', error);
    } finally {
      patchTourUi({ busy: false });
    }
  }, [enterSample]);

  // Whether the offer was already made in this session.
  const askedAtLaunch = React.useRef(false);

  // What the rest of the app can ask of the tour.
  React.useEffect(
    () =>
      installTourController({
        openHelp: () => patchTourUi({ help: true, guide: null }),
        openGuide: (article = 'start', section = null) =>
          patchTourUi({ help: true, guide: { article, section }, shortcuts: false }),
        openShortcuts: () => patchTourUi({ shortcuts: true }),
        startTour: () => void startFromHelp(),
        resumeTour: () => void resume(),
        offerTour: () => {
          // Asked now, so the reminder at launch must not ask again in this same session.
          askedAtLaunch.current = true;
          const kind = launchOffer(tourProgress.get());
          if (kind) {
            tourProgress.set(offerShown);
            patchTourUi({ offer: kind });
          }
        },
        restoreSample: () => void restoreSample(),
        deleteSample: () => void deleteSample(),
        focusCard: () =>
          document
            .querySelector<HTMLElement>('[data-tour-card] [data-tour-heading]')
            ?.focus({ preventScroll: true }),
      }),
    [startFromHelp, resume, restoreSample, deleteSample],
  );

  // "Remind me later" asks once more, on the next launch, once the app is ready.
  React.useEffect(() => {
    if (askedAtLaunch.current || blocked || !activeWorkspace) return;
    askedAtLaunch.current = true;
    if (launchOffer(tourProgress.get()) === 'last') {
      tourProgress.set(offerShown);
      patchTourUi({ offer: 'last' });
    }
  }, [blocked, activeWorkspace]);

  // Each new step takes the person to the screen it is about.
  const shownStep = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!running || !inSample || !activeWorkspace) {
      shownStep.current = null;
      return;
    }
    const step = currentStep(progress);
    const key = `${activeWorkspace.id}:${progress.step}`;
    if (shownStep.current === key) return;
    shownStep.current = key;
    setAnnouncement(
      t('tour.announce_step', {
        current: progress.step + 1,
        total: STEP_COUNT,
        title: t(step.titleKey),
      }),
    );
    void goToStepScreen(step, activeWorkspace.id, bridgeRef.current).catch((error) =>
      console.error('Could not open the screen for this step:', error),
    );
  }, [running, inSample, activeWorkspace, progress]);

  // A finished goal is announced; a finished step says what to do next.
  const announced = React.useRef('');
  React.useEffect(() => {
    if (!running) return;
    const step = currentStep(progress);
    const seen = progress.seen[step.id] ?? [];
    const key = `${step.id}:${seen.join(',')}`;
    if (announced.current === key) return;
    const wasStep = announced.current.split(':')[0];
    announced.current = key;
    if (wasStep !== step.id || seen.length === 0) return;
    const latest = step.goals.find((g) => g.signal === seen[seen.length - 1]);
    const all = step.goals.every((g) => seen.includes(g.signal));
    setAnnouncement(
      [
        latest ? t('tour.announce_done', { goal: t(latest.labelKey) }) : '',
        all ? t('tour.announce_all_done') : '',
      ]
        .filter(Boolean)
        .join(' '),
    );
  }, [running, progress]);

  // The last step ends in the "You're set" card. It belongs to the moment of finishing: a tour that
  // was already finished when the app opened says nothing.
  const lastRun = React.useRef(progress.run);
  React.useEffect(() => {
    const before = lastRun.current;
    lastRun.current = progress.run;
    if (progress.run === 'finished' && before !== 'finished') {
      patchTourUi({ finished: true });
      restoreCitationStyle();
    }
  }, [progress.run]);

  const skipOffer = React.useCallback(() => {
    tourProgress.set(answerSkip);
    patchTourUi({ offer: null, problem: null });
  }, []);
  const laterOffer = React.useCallback(() => {
    tourProgress.set(answerLater);
    patchTourUi({ offer: null, problem: null });
  }, []);
  const closeTour = React.useCallback(() => {
    tourProgress.set(pauseTour);
    restoreCitationStyle();
  }, []);

  // Esc skips the offer, or closes the tour, unless it is meant for a dialog or menu on top.
  React.useEffect(() => {
    if (!ui.offer && !running) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || otherLayerOpen()) return;
      event.preventDefault();
      if (tourUi.get().offer) skipOffer();
      else closeTour();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ui.offer, running, skipOffer, closeTour]);

  const onShowMe = React.useCallback(async () => {
    const { activeWorkspace: now } = stateRef.current;
    if (!now || !isTourWorkspace(now)) return;
    patchTourUi({ busy: true });
    try {
      await showMe(currentStep(tourProgress.get()), now.id, bridgeRef.current);
    } catch (error) {
      console.error('Could not do that step for the person:', error);
    } finally {
      patchTourUi({ busy: false });
    }
  }, []);

  return (
    <>
      <div aria-live="polite" aria-atomic="true" className="sr-only" data-testid="tour-live">
        {announcement}
      </div>

      {ui.offer && !running ? (
        <TourOfferCard
          last={ui.offer === 'last'}
          busy={ui.busy}
          problem={ui.problem}
          onStart={() => void begin()}
          onSkip={skipOffer}
          onLater={laterOffer}
        />
      ) : null}

      {running ? (
        <TourCard
          progress={progress}
          lookupsOn={lookupsOn}
          inSample={inSample}
          busy={ui.busy}
          onShowMe={() => void onShowMe()}
          onBack={() => tourProgress.set(previousStep)}
          onNext={() => tourProgress.set(nextStep)}
          onSkipStep={() => tourProgress.set(skipStep)}
          onClose={closeTour}
          onGoToSample={() => void resume()}
        />
      ) : null}

      {ui.finished && progress.run === 'finished' ? (
        <TourFinishedCard
          canReturn={workspaces.some((w) => !isTourWorkspace(w))}
          onGuide={() =>
            patchTourUi({ finished: false, help: true, guide: { article: 'start', section: null } })
          }
          onShortcuts={() => patchTourUi({ shortcuts: true })}
          onReturn={() => {
            void leaveSample();
            patchTourUi({ finished: false });
          }}
          onDeleteSample={() => void deleteSample()}
          onDone={() => patchTourUi({ finished: false })}
        />
      ) : null}

      <Dialog open={ui.confirmStart} onOpenChange={(open) => patchTourUi({ confirmStart: open })}>
        <DialogContent className="max-w-md" data-testid="tour-confirm">
          <DialogHeader>
            <DialogTitle>{t('guide.sample.protect_title')}</DialogTitle>
            <DialogDescription>{t('guide.sample.protect_body')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => patchTourUi({ confirmStart: false })}>
              {t('tour.not_now')}
            </Button>
            <Button variant="primary" onClick={() => void begin()}>
              {t('tour.start_in_sample')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <HelpDialog
        open={ui.help}
        guide={ui.guide}
        progress={progress}
        hasSample={Boolean(tourWorkspace)}
        onOpenChange={(open) => patchTourUi(open ? { help: true } : { help: false, guide: null })}
        onGuide={(article, section) => patchTourUi({ guide: { article, section } })}
        onHome={() => patchTourUi({ guide: null })}
        onStartTour={() => void startFromHelp()}
        onResumeTour={() => void resume()}
        onShortcuts={() => patchTourUi({ help: false, guide: null, shortcuts: true })}
        onRestoreSample={() => void restoreSample()}
        onDeleteSample={() => void deleteSample()}
      />

      <ShortcutsSheet
        open={ui.shortcuts}
        onOpenChange={(open) => patchTourUi({ shortcuts: open })}
        shortcuts={shortcuts}
        platform={platform}
      />
    </>
  );
}

/** The step list, for tests that walk the whole tour. */
export const TOUR_STEP_IDS = TOUR_STEPS.map((step) => step.id);
