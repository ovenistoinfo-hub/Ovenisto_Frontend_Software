import { describe, expect, it } from 'vitest';
import { labelCells } from './stackTable';

const kinds = (head: string[], row: string) => {
  const table = document.createElement('table');
  table.innerHTML = `<thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody><tr>${row}</tr></tbody>`;
  labelCells(table);
  return [...table.tBodies[0].rows[0].cells].map((c) => [c.dataset.label ?? '', c.dataset.cell ?? '']);
};

describe('labelCells', () => {
  it('names each cell, drops the row number and finds the title and the buttons', () => {
    expect(kinds(['SN', 'Name', 'Phone', 'Actions'], '<td>1</td><td>Ali</td><td>0300</td><td><button>x</button></td>'))
      .toEqual([['SN', 'skip'], ['Name', 'title'], ['Phone', ''], ['Actions', 'actions']]);
  });
  it('puts a photo or a tick box beside the title, and hides an empty last column', () => {
    expect(kinds(['Photo', 'Name', ''], '<td><img></td><td>Ali</td><td></td>'))
      .toEqual([['Photo', 'lead'], ['Name', 'title-beside'], ['', 'skip']]);
    expect(kinds(['', 'Name'], '<td><button role="checkbox"></button></td><td>Ali</td>')[0][1]).toBe('lead');
  });
  it('lets a spanning cell take the whole width', () => {
    expect(kinds(['Name', 'Phone'], '<td colspan="2">Nothing here</td>')).toEqual([['Name', 'wide']]);
  });
});
