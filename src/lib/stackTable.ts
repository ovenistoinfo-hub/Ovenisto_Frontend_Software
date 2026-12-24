/**
 * Prepares a table for the phone layout in index.css, where each row is a card: every cell gets its column's name
 * (`data-label`) and what it is in the card (`data-cell`).
 */
export function labelCells(table: HTMLTableElement): void {
  const labels: string[] = [];
  for (const th of table.tHead?.rows[table.tHead.rows.length - 1]?.cells ?? []) {
    labels.push(th.textContent?.trim() ?? '', ...Array(th.colSpan - 1).fill(''));
  }
  const bodies = [...table.tBodies, ...(table.tFoot ? [table.tFoot] : [])];
  for (const row of bodies.flatMap((b) => [...b.rows])) {
    let column = 0;
    let titled = false;
    let lead = false;
    for (const cell of row.cells) {
      const label = labels[column] ?? '';
      const last = column + cell.colSpan >= labels.length;
      column += cell.colSpan;
      let kind = '';
      if (cell.colSpan > 1) kind = 'wide';
      else if (/^(sn|sr|no|#)\.?\s*#?$/i.test(label)) kind = 'skip';
      else if (/^actions?$/i.test(label) || (!label && last && cell.querySelector('button, a'))) kind = 'actions';
      else if (!label && !cell.textContent?.trim() && !cell.querySelector('button, input, img')) kind = 'skip';
      else if (!titled && (!label || /^(photo|image)$/i.test(label))) { kind = 'lead'; lead = true; }
      else if (!titled) { kind = lead ? 'title-beside' : 'title'; titled = true; }
      set(cell, 'data-label', label);
      set(cell, 'data-cell', kind);
    }
  }
}

function set(cell: Element, name: string, value: string) {
  if (cell.getAttribute(name) === value) return;
  if (value) cell.setAttribute(name, value);
  else cell.removeAttribute(name);
}
