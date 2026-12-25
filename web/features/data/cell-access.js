// 格子访问展示只消费快照中的 arrayAccess，不推测 C++ 执行路径。
import { positionOf } from './index-markers.js';

function followTarget(snapshot, data, settings) {
  const follow = settings?.follow;
  if (!follow) return null;
  const item = snapshot.variables.find(v => v.id === follow.id);
  const {offset, position} = positionOf(data, follow.axis, item);
  return offset == null ? null : {axis: follow.axis, offset, position};
}

function targetsForWindow(data, access, follow) {
  if (!follow) return access;
  const {axis, offset} = follow;
  if (!data.matrixWindow) return [{coordinates:[offset + data.lowerBounds[0]]}];
  const {rowOffset, columnOffset} = data.matrixWindow;
  const points = access.length ? access : [{coordinates: [rowOffset + data.lowerBounds[0], columnOffset + data.lowerBounds[1]]}];
  return points.map(item => {
    const coordinates = [...item.coordinates];
    coordinates[axis] = offset + data.lowerBounds[axis];
    return {coordinates};
  });
}

function matrixWindowForAccess(data, targets) {
  const points = targets.map(item => item.coordinates.map((coordinate, axis) => coordinate - data.lowerBounds[axis]))
    .filter(point => point.length === 2 && point.every((coordinate, axis) => Number.isSafeInteger(coordinate) && coordinate >= 0 && coordinate < data.shape[axis]));
  if (!points.length) return null;
  let { rows, columns } = data.matrixWindow;
  const bounds = [0, 1].map(axis => {
    const values = points.map(point => point[axis]);
    const low = Math.min(...values);
    const high = Math.max(...values);
    return { low, high, span: high - low + 1, primary: values[0] };
  });
  const [rowSpan, columnSpan] = bounds.map(axis => axis.span);
  if (rowSpan * columnSpan <= 200) {
    const expandedRows = Math.max(rows, rowSpan);
    const expandedColumns = Math.max(columns, columnSpan);
    if (expandedRows * expandedColumns <= 200) {
      rows = expandedRows;
      columns = expandedColumns;
    } else {
      rows = Math.min(expandedRows, Math.floor(200 / columnSpan));
      columns = Math.min(expandedColumns, Math.floor(200 / rows));
    }
  }
  const [rowOffset, columnOffset] = [rows, columns].map((size, axis) => {
    const { low, high, span, primary } = bounds[axis];
    const current = axis ? data.matrixWindow.columnOffset : data.matrixWindow.rowOffset;
    if (low >= current && high < current + size) return current;
    const pageStart = Math.floor(primary / size) * size;
    // 同一窗放得下的目标一起展示，否则优先定位写入目标。
    return span <= size ? Math.min(low, Math.max(pageStart, high - size + 1)) : pageStart;
  });
  return { rowOffset, columnOffset, rows, columns };
}
async function revealWindows(result, loadWindow, settings) {
  if (result.status !== 'paused') return result;
  const access = result.arrayAccess || {writes: [], reads: []};
  for (const original of result.variables || []) {
    const variable = result.variables.find(item => item.id === original.id);
    const data = variable.data;
    if (!data || variable.state !== 'ok') continue;
    const writes = access.writes.filter(item => item.variableId === variable.id);
    const reads = access.reads.filter(item => item.variableId === variable.id);
    const uses = (access.uses || []).filter(item => item.variableId === variable.id);
    const follow = followTarget(result, data, settings.get(variable.id));
    const targets = targetsForWindow(data, [...writes, ...reads, ...uses], follow);
    if (!targets.length) continue;
    const loaded = new Set(data.elements.map(item => item.coordinates.join(',')));
    if (targets.every(item => loaded.has(item.coordinates.join(',')))) continue;
    if (data.matrixWindow) {
      const matrixWindow = matrixWindowForAccess(data, targets);
      if (matrixWindow && Object.keys(matrixWindow).some(key => matrixWindow[key] !== data.matrixWindow[key])) result = await loadWindow({ runId: result.runId, variableId: variable.id, matrixWindow });
      continue;
    }
    const flatten = item => item.coordinates.reduce((index, value, axis) => index * data.shape[axis] + value - (data.lowerBounds[axis] || 0), 0);
    const indices = targets.map(flatten).filter(value => Number.isSafeInteger(value) && value >= 0 && value < data.total);
    if (!indices.length) continue;
    const first = indices[0]; // 源目标相距过远时，优先保证写入位置可见。
    const low = Math.min(...indices),
      high = Math.max(...indices);
    const limit = Math.min(200, Math.max(data.limit || 50, high - low < 200 ? high - low + 1 : 50));
    const offset = Math.max(0, Math.min(high - low < limit ? low - Math.floor((limit - high + low - 1) / 2) : first - Math.floor(limit / 2), Math.max(0, data.total - limit)));
    result = await loadWindow({
      runId: result.runId,
      variableId: variable.id,
      offset,
      limit
    });
  }
  return result;
}
function coordinates(access, variableId) {
  const accessCoordinates = items => new Set((items || []).filter(item => item.variableId === variableId).map(item => item.coordinates.join(',')));
  const reads = accessCoordinates(access?.reads);
  const writes = accessCoordinates(access?.writes);
  const uses = accessCoordinates(access?.uses);
  return {
    reads,
    writes,
    uses
  };
}
function mark(cell, coordinates, {
  reads,
  writes,
  uses
}) {
  const key = coordinates.join(',');
  const read = reads.has(key),
    write = writes.has(key);
  const used = uses.has(key) && !read && !write;
  if (used) cell.classList.add('access-use');
  if (read) cell.classList.add('access-read');
  if (write) cell.classList.add('access-write');
  if (read || write) cell.dataset.access = read && write ? 'read-write' : write ? 'write' : 'read';else if (used) cell.dataset.access = 'use';
  if (used) cell.title = [cell.title, '本步用作函数实参；函数内部读写未展开'].filter(Boolean).join('；');
}
function appendUseNote(summary, access) {
  if (access.uses.size) {
    const useNote = document.createElement('span');
    useNote.className = 'access-use-note';
    useNote.textContent = ' · 本步传入函数';
    useNote.title = '紫色格子：本步用作函数实参';
    summary.append(useNote);
  }
}
// 只移动放不下目标的轴。轴标题固定时遮住的区域不计入可见宽高。
export function revealCells(card, cells, follow = null) {
  const scroll = card.querySelector('.structure-scroll');
  const bounds = scroll.getBoundingClientRect();
  const matrix = card.dataset.kind === 'matrix';
  const corner = card.querySelector('.grid-name')?.getBoundingClientRect();
  const targets = cells.filter(Boolean);
  for (const vertical of [false, true]) {
    const axis = matrix && !vertical ? 1 : 0;
    const tracked = follow && (!vertical || matrix) && follow.axis === axis;
    const target = tracked ? card.querySelector(matrix
      ? `.grid-axis[data-axis="${axis}"][data-coordinate="${follow.position}"]`
      : `.element[data-coordinates="${follow.position}"]`) : targets[0];
    if (!target) continue;
    const start = vertical ? 'top' : 'left';
    const end = vertical ? 'bottom' : 'right';
    const low = bounds[start] + (vertical ? corner?.height || 0 : corner?.width || 0);
    const high = bounds[start] + (vertical ? scroll.clientHeight : scroll.clientWidth);
    const rects = (tracked ? [target] : targets).map(el => el.getBoundingClientRect());
    let first = Math.min(...rects.map(r => r[start]));
    let last = Math.max(...rects.map(r => r[end]));
    if (last - first > high - low) {
      first = rects[0][start];
      last = rects[0][end];
    }
    const delta = first < low ? Math.floor(first - low) : last > high ? Math.ceil(last - high) : 0;
    if (vertical) scroll.scrollTop += delta;
    else scroll.scrollLeft += delta;
  }
}

function focus(container, snapshot, dataSettings) {
  if (!snapshot) return;
  const step = snapshot.runId + ':' + snapshot.step;
  let primary;
  for (const card of container.querySelectorAll('.data-card[open]')) {
    const settings = dataSettings.get(card.dataset.variableId);
    if (settings.viewStep === step) continue;
    settings.viewStep = step;
    const variable = snapshot.variables.find(item => item.id === card.dataset.variableId);
    const follow = followTarget(snapshot, variable.data, settings);
    const cells = [...card.querySelectorAll('[data-access]')].sort((a,b) =>
      Number(b.classList.contains('access-write')) - Number(a.classList.contains('access-write')));
    if (follow && variable.data.matrixWindow) {
      // 写入格可能在跟随轴的窗口外，另一轴仍要使用它的真实行号或列号。
      const axis = 1 - follow.axis;
      const access = coordinates(snapshot.arrayAccess, variable.id);
      const headers = [...access.writes, ...access.reads, ...access.uses].map(key =>
        card.querySelector(`.grid-axis[data-axis="${axis}"][data-coordinate="${key.split(',')[axis]}"]`));
      revealCells(card, headers, follow);
    } else {
      revealCells(card, cells, follow);
    }
    const target = follow ? card.querySelector(`.index-pointer[data-axis="${follow.axis}"][data-position="${follow.position}"]`) : cells[0];
    if (target && (!primary || target.classList.contains('access-write'))) primary = target;
  }
  if (primary) {
    const body = primary.closest('.data-body');
    const bounds = body.getBoundingClientRect(), rect = primary.getBoundingClientRect();
    if (rect.top < bounds.top || rect.bottom > bounds.bottom) body.scrollTop += rect.top - bounds.top - body.clientHeight / 2 + rect.height / 2;
  }
}
function animate(animateFeedback) {
  for (const cell of document.querySelectorAll('.element.access-read:not(.access-write), .element.access-use')) {
    animateFeedback(cell, [{
      opacity: .55
    }, {
      opacity: 1
    }], 140);
  }
  for (const cell of document.querySelectorAll('.element.access-write')) {
    animateFeedback(cell.querySelector('.element-value'), [{
      opacity: .35,
      transform: 'scale(.96)',
      offset: 0
    }, {
      opacity: .35,
      transform: 'scale(.96)',
      offset: .4
    }, {
      opacity: 1,
      transform: 'scale(1)'
    }], 280);
  }
}
function isMarked(cell) {
  return cell.matches('.access-read, .access-write, .access-use');
}
export { revealWindows, coordinates, mark, appendUseNote, focus, animate, isMarked };
