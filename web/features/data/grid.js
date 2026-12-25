import { node } from '../../shared/dom.js';

function track(values) {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  return sorted.flatMap((value, i) => i && value > sorted[i - 1] + 1 ? [null, value] : [value]);
}

function axisHeader(axis, position) {
  const header = node('div', undefined, 'grid-axis');
  const label = node('span', position === null ? '…' : `[${position}]`, 'axis-label');
  if (position !== null) {
    header.dataset.axis = axis;
    header.dataset.coordinate = position;
  }
  if (position === null) header.classList.add('axis-gap');
  header.append(label);
  return header;
}

export function matrixLayout(grid, variable) {
  const { elements, matrixWindow: window, lowerBounds, shape, rowLengths } = variable.data;
  const positions = (axis, start, count) => window
    ? Array.from({ length: Math.min(count, shape[axis] - start) }, (_, n) => start + lowerBounds[axis] + n)
    : track(elements.map(element => element.coordinates[axis]));
  const rows = positions(0, window?.rowOffset, window?.rows);
  const columns = positions(1, window?.columnOffset, window?.columns);
  grid.setAttribute('aria-label', variable.name + ' 二维数组行列逻辑视图');
  grid.style.gridTemplateColumns = 'var(--gutter) ' + (columns.map(() => 'minmax(52px, max-content)').join(' ') || 'max-content');
  grid.style.gridTemplateRows = `46px ${rows.length ? 'repeat(' + rows.length + ', 35px)' : ''}`;
  const corner = node('strong', variable.name, 'grid-name');
  grid.append(corner);
  for (const column of columns) grid.append(axisHeader(1, column));
  const loaded = new Set(elements.map(element => element.coordinates.join(',')));
  for (const [i, row] of rows.entries()) {
    const header = axisHeader(0, row);
    header.style.gridArea = `${i + 2} / 1`;
    grid.append(header);
    if (row === null) continue;
    const length = rowLengths ? rowLengths[row] : shape[1];
    if (length === 0 || length == null) {
      const note = node('span', length === 0 ? '空行' : '行长未知', 'matrix-note');
      note.style.gridArea = `${i + 2} / 2 / auto / -1`;
      grid.append(note);
      continue;
    }
    for (const [j, column] of columns.entries()) {
      if (column === null || column >= lowerBounds[1] + length || loaded.has(`${row},${column}`)) continue;
      const unread = node('span', '未读取', 'matrix-unread');
      unread.style.gridArea = `${i + 2} / ${j + 2}`;
      grid.append(unread);
    }
  }
  if (rows.length && columns.length) {
    const bracket = node('div', undefined, 'matrix-bracket');
    if (rowLengths?.some(length => length !== shape[1])) {
      bracket.classList.add('ragged');
      for (const [i, row] of rows.entries()) {
        const last = columns.findLastIndex(c => c < rowLengths[row]);
        if (last < 0) continue;
        const end = node('div', undefined, 'matrix-bracket row-end');
        end.style.gridArea = `${i + 2} / ${last + 2}`;
        grid.append(end);
      }
    }
    grid.append(bracket);
  }
  return (slot, [row, column]) => {
    slot.style.gridArea = `${rows.indexOf(row) + 2} / ${columns.indexOf(column) + 2}`;
    slot.classList.toggle('alternate', Boolean((row - lowerBounds[0]) % 2));
  };
}

export function inspectGrid(grid, variable, output, settings, snapshot) {
  const step = snapshot.runId + ':' + snapshot.step;
  if (settings.selectionStep !== step) {
    settings.selectionStep = step;
    settings.selectedCell = null;
  }
  const cells = new Map();
  let hovered, focused;
  function show() {
    const current = hovered || focused || cells.get(settings.selectedCell);
    grid.querySelectorAll('.inspecting, .axis-active').forEach(el => el.classList.remove('inspecting', 'axis-active'));
    output.textContent = current?.getAttribute('aria-label') || '';
    output.title = output.textContent;
    if (!current) return;
    current.classList.add('inspecting');
    const coords = current.dataset.coordinates.split(',');
    if (coords.length === 1) current.parentElement.querySelector('.element-index').classList.add('axis-active');
    else coords.forEach((value, axis) => grid.querySelector(`[data-axis="${axis}"][data-coordinate="${value}"] .axis-label`)?.classList.add('axis-active'));
  }
  for (const cell of grid.querySelectorAll('.element[data-coordinates]')) {
    const key = cell.dataset.coordinates;
    cells.set(key, cell);
    cell.tabIndex = 0;
    cell.setAttribute('role', 'button');
    cell.setAttribute('aria-label', variable.name + '[' + key.split(',').join('][') + '] = ' + cell.querySelector('.element-value').textContent);
    cell.setAttribute('aria-pressed', String(key === settings.selectedCell));
    cell.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch') { hovered = cell; show(); }
    });
    cell.addEventListener('pointerleave', () => { hovered = null; show(); });
    cell.addEventListener('focus', () => {
      if (cell.matches(':focus-visible')) hovered = null;
      focused = cell;
      show();
    });
    cell.addEventListener('blur', () => { focused = null; show(); });
    cell.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); cell.click(); }
    });
    cell.addEventListener('click', () => {
      cells.get(settings.selectedCell)?.setAttribute('aria-pressed', 'false');
      settings.selectedCell = settings.selectedCell === key ? null : key;
      cell.setAttribute('aria-pressed', String(settings.selectedCell === key));
      focused = null;
      show();
    });
  }
  show();
}
