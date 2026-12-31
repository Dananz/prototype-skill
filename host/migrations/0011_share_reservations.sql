-- Completed shares retain their owners in shares. Old unused IDs are unclaimed and cannot authorize a new upload.
ALTER TABLE ids ADD COLUMN reserved_by TEXT REFERENCES owners(id);
ALTER TABLE ids ADD COLUMN reserved_until INTEGER;
