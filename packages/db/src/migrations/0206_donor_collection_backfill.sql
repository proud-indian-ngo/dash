-- Donors created on the Donors page recorded no collection event before the
-- form started writing one. Give each directory party without any event one
-- manual_entry record dated at the party's creation, noting it was added later.
INSERT INTO "private"."collection_event" (
  "id", "party_id", "channel", "purpose", "processing_basis",
  "notice_version", "evidence_note", "occurred_at", "created_by"
)
SELECT uuidv7(), p."id", 'manual_entry', 'donation receipt and statutory filing',
  'voluntary_provision_7a', NULL,
  'recorded on 2026-12-03 for a donor entered by staff before this was logged; notice version not recorded',
  p."created_at", p."created_by"
FROM "party" p
WHERE EXISTS (
    SELECT 1 FROM "party_role" r
    WHERE r."party_id" = p."id"
      AND r."role" IN ('donor', 'sponsor', 'grantor', 'intermediary')
  )
  AND NOT EXISTS (
    SELECT 1 FROM "private"."collection_event" e WHERE e."party_id" = p."id"
  );
