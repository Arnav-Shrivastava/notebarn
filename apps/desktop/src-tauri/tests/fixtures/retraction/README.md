# Retraction Watch sample

`retraction_watch_sample.csv` holds 26 **made-up** rows in the format of the Retraction Watch list:
16 retractions, 4 expressions of concern, 4 corrections and 2 reinstatements. The columns are those
of the real file; the awkward values it contains are kept (a DOI in capitals, a notice with the
paper's own DOI, `Unavailable`, a PubMed id of 0). Every title, author, institution, journal and
identifier is invented, and every DOI starts with the test prefix `10.5555/`, so the file carries no
one's name and nothing from the list itself, which states no licence.

It is test data only. It is not shipped with the app and the app never reads it. The licence of the
list is discussed in `THIRD_PARTY_NOTICES.md`.
