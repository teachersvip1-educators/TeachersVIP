-- Correct the offer copy without overwriting a subsequent admin edit.
UPDATE deals
SET description = 'Show your TeachersVIP ID at PINCHO in Harper’s Preserve to receive 25% off every day.'
WHERE id = 'pincho-conroe-25-off'
  AND description = 'Show a valid teacher ID at PINCHO in Harper’s Preserve to receive 25% off every day.';

UPDATE deals
SET restrictions = 'In-store only at the Conroe – Harper’s Preserve location. Show your TeachersVIP ID.'
WHERE id = 'pincho-conroe-25-off'
  AND restrictions = 'In-store only at the Conroe – Harper’s Preserve location. Show a valid teacher ID.';
