// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export interface ZoteroItemRow {
  itemID: number;
  itemTypeID: number;
  typeName: string;
  key: string;
  dateAdded: string;
  dateModified: string;
  clientDateModified: string;
}

export interface ZoteroCreatorRow {
  itemID: number;
  creatorID: number;
  creatorTypeID: number;
  creatorType: string;
  orderIndex: number;
  firstName: string | null;
  lastName: string;
  fieldMode: number;
}

export interface ZoteroFieldRow {
  itemID: number;
  fieldID: number;
  fieldName: string;
  value: string;
}

export interface ZoteroCollectionRow {
  collectionID: number;
  collectionName: string;
  parentCollectionID: number | null;
  key: string;
}

export interface ZoteroCollectionItemRow {
  collectionID: number;
  itemID: number;
  orderIndex: number;
}

export interface ZoteroTagRow {
  tagID: number;
  name: string;
}

export interface ZoteroItemTagRow {
  itemID: number;
  tagID: number;
  type: number;
}

export interface ZoteroNoteRow {
  itemID: number;
  parentItemID: number | null;
  note: string;
  title: string | null;
}

export interface ZoteroAttachmentRow {
  itemID: number;
  parentItemID: number | null;
  linkMode: number; // 0=imported file, 1=imported url, 2=linked file, 3=linked url
  contentType: string | null;
  path: string | null;
  storageHash: string | null;
  key: string;
}

export interface ZoteroAnnotationRow {
  itemID: number;
  parentItemID: number;
  type: number; // 1=highlight, 2=note, 3=rect, 4=ink
  authorName: string | null;
  text: string | null;
  comment: string | null;
  color: string | null;
  pageLabel: string | null;
  sortIndex: string;
  position: string; // JSON
  isExternal: number;
}

export interface NoteBarnReference {
  id: string;
  workspace_id: string;
  item_type: string;
  title: string;
  abstract: string | null;
  publication_title: string | null;
  date: string | null;
  doi: string | null;
  url: string | null;
  citation_key: string | null;
  extra_fields: string; // JSON
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  hlc: string;
}

export interface NoteBarnCreator {
  id: string;
  workspace_id: string;
  reference_id: string;
  creator_type: string;
  first_name: string | null;
  last_name: string;
  position: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  hlc: string;
}

export interface NoteBarnCollection {
  id: string;
  workspace_id: string;
  parent_id: string | null;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  hlc: string;
}

export interface NoteBarnCollectionItem {
  id: string;
  workspace_id: string;
  collection_id: string;
  reference_id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  hlc: string;
}

export interface NoteBarnTag {
  id: string;
  workspace_id: string;
  name: string;
  color: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  hlc: string;
}

export interface NoteBarnReferenceTag {
  id: string;
  workspace_id: string;
  reference_id: string;
  tag_id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  hlc: string;
}

export interface NoteBarnAttachment {
  id: string;
  workspace_id: string;
  reference_id: string | null;
  page_id: string | null;
  blob_id: string | null;
  filename: string;
  mime_type: string;
  file_size: number;
  path: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  hlc: string;
}

export interface NoteBarnAnnotation {
  id: string;
  workspace_id: string;
  attachment_id: string;
  page_number: number;
  annotation_type: string;
  text: string | null;
  comment: string | null;
  color: string | null;
  position_data: string; // JSON
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  hlc: string;
}

export interface UnmappedFieldDetail {
  fieldName: string;
  count: number;
  sampleValues: string[];
}

export interface CategoryMetric {
  category: string;
  countIn: number;
  countOut: number;
  fidelityPercent: number;
  notes: string;
}

export interface FidelityReport {
  datasetName: string;
  zoteroPath: string;
  totalItemsIn: number;
  totalItemsOut: number;
  referencesIn: number;
  referencesOut: number;
  creatorsIn: number;
  creatorsOut: number;
  fieldsIn: number;
  fieldsOut: number;
  unmappedFields: UnmappedFieldDetail[];
  collectionsIn: number;
  collectionsOut: number;
  collectionItemsIn: number;
  collectionItemsOut: number;
  tagsIn: number;
  tagsOut: number;
  referenceTagsIn: number;
  referenceTagsOut: number;
  notesIn: number;
  notesOut: number;
  attachmentsIn: number;
  attachmentsOut: number;
  storedAttachmentsCount: number;
  linkedAttachmentsCount: number;
  annotationsIn: number;
  annotationsOut: number;
  annotationConversionRate: number;
  deletedItemsIn: number;
  deletedItemsOut: number;
  timeTakenMs: number;
  throughputItemsPerSec: number;
  dbSizeBeforeBytes: number;
  dbSizeAfterBytes: number;
  categories: CategoryMetric[];
  losses: string[];
  decisionRuleCheck: {
    itemsRatio: number;
    collectionsRatio: number;
    tagsRatio: number;
    annotationsRatio: number;
    meetsGoCriteria: boolean;
  };
}

