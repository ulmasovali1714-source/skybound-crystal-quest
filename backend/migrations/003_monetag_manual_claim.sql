ALTER TABLE skybound_monetag_milestones
  DROP CONSTRAINT skybound_monetag_milestones_progress_check;

ALTER TABLE skybound_monetag_milestones
  ADD CONSTRAINT skybound_monetag_milestones_progress_check
  CHECK (progress BETWEEN 0 AND 5);
