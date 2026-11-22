import { node } from '../../shared/dom.js';

const palette = ['#007f83', '#8555c4', '#bd356d', '#336dc1', '#867000', '#a44b23', '#477c35'];
export function isIndexCandidate(variable) {
  const type = variable.type.replace(/\b(?:const|volatile)\b/g, '').trim().replace(/\s+/g, ' ');
  return !variable.data && /^(?:(?:unsigned|signed)(?: (?:int|char|short(?: int)?|long(?: long)?(?: int)?))?|int|char|short(?: int)?|long(?: long)?(?: int)?|(?:std::)?size_t|(?:std::)?ptrdiff_t)$/.test(type);
}
export function indexColor(variable) {
  const serial = variable?.indexColor || 0;
  return serial < palette.length ? palette[serial] : `hsl(${(serial * 137.508) % 360} 55% 42%)`;
}
export function mergeIndices(settings, snapshot, variable) {
  settings.manualIndices ||= [...(settings.axes || [])];
  settings.excludedIndices ||= [];
  settings.axes = [...new Set([...settings.manualIndices, ...(snapshot?.indexAssociations?.[variable.id] || [])])]
    .filter(id => id && !settings.excludedIndices.includes(id));
}
export function chooseIndex(settings, id, checked) {
  settings.manualIndices = (settings.manualIndices || []).filter(value => value !== id);
  settings.excludedIndices = (settings.excludedIndices || []).filter(value => value !== id);
  if (checked) settings.manualIndices.push(id);
  else settings.excludedIndices.push(id);
}
export function indexChoices(settings, candidates, rerender) {
  const controls = node('details', undefined, 'multi-index-controls');
  controls.open = Boolean(settings.indexOpen);
  controls.addEventListener('toggle', () => { if (controls.isConnected) settings.indexOpen = controls.open; });
  controls.append(node('summary', '下标标记'));
  controls.append(node('p', '自动跟随当前循环；手动勾选可固定显示。', 'data-note'));
  for (const item of candidates.filter(isIndexCandidate)) {
    const label = node('label');
    const input = node('input');
    input.type = 'checkbox';
    input.checked = settings.axes.includes(item.id);
    const name = item.name + (item.kind === 'global' ? '（全局）' : '');
    input.setAttribute('aria-label', `关联下标 ${name}`);
    input.addEventListener('change', () => {
      chooseIndex(settings, item.id, input.checked);
      rerender();
    });
    label.append(input, document.createTextNode(name));
    if (input.checked && !settings.manualIndices.includes(item.id)) {
      const pin = node('button', '固定');
      pin.type = 'button';
      pin.setAttribute('aria-label', `固定下标 ${name}`);
      pin.addEventListener('click', () => { chooseIndex(settings, item.id, true); rerender(); });
      label.append(pin);
    }
    controls.append(label);
  }
  return controls;
}
export function markerValues(snapshot, settings) {
  settings.indexMetadata ||= {};
  return settings.axes.map(id => {
    const current = snapshot.variables.find(item => item.id === id);
    if (current) settings.indexMetadata[id] = { name: current.name, indexColor: current.indexColor };
    const variable = current || { ...settings.indexMetadata[id], state: 'out_of_scope' };
    const parse = value => /^-?\d+$/.test(value ?? '') ? BigInt(value) : null;
    return { id, variable, value: variable?.state === 'ok' ? parse(variable.value) : null };
  });
}
export function addIndexBadges(cell, markers) {
  const group = node('div', undefined, 'index-pointer');
  group.dataset.position = cell.dataset.coordinates;
  group.dataset.indexId = markers.map(marker => marker.id).join('|');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', `${cell.parentElement.querySelector('.element-index').textContent} 的下标变量`);
  for (const marker of markers) {
    const badge = node('span', marker.variable?.name || '下标变量', 'index-badge');
    badge.style.setProperty('--index-color', indexColor(marker.variable));
    group.append(badge);
  }
  cell.classList.add('indexed');
  cell.before(group);
}

export function drawMarkers(card, variable, markers, locate) {
  const grid = card.querySelector('.array-grid');
  const data = variable.data;
  const lower = BigInt(data.lowerBounds[0] || 0);
  const upper = lower + BigInt(data.total);
  const hints = node('div', undefined, 'index-hints');
  const leftHints = node('div', undefined, 'index-hints-left');
  const rightHints = node('div', undefined, 'index-hints-right');
  hints.append(leftHints, node('div', undefined, 'index-hints-unknown'), rightHints);
  card.querySelector('.data-content').insertBefore(hints, card.querySelector('.structure-scroll'));
  const cells = new Map([...grid.querySelectorAll('.element[data-coordinates]')].map(cell => [cell.dataset.coordinates, cell]));
  const targets = new Map();
  for (const marker of markers) {
    if (marker.value === null) continue;
    const position = String(marker.value);
    const name = marker.variable?.name || '下标变量';
    const color = indexColor(marker.variable);
    const cell = cells.get(position);
    if (cell) {
      if (!targets.has(cell)) targets.set(cell, []);
      targets.get(cell).push(marker);
    } else {
      const outside = marker.value < lower || marker.value >= upper;
      const left = marker.value < BigInt(data.offset) + lower;
      const hint = node(outside ? 'span' : 'button', `${left ? '← ' : ''}${name}${outside ? ' · 越界' : ''}${left ? '' : ' →'}`);
      hint.style.color = color;
      hint.title = outside ? `${name} 超出数组范围` : `定位 ${name}`;
      if (!outside) {
        hint.type = 'button';
        hint.setAttribute('aria-label', `定位下标 ${name}`);
        hint.addEventListener('click', () => locate(Number(marker.value - lower)));
      }
      (left ? leftHints : rightHints).append(hint);
    }
  }
  for (const [cell, members] of targets) addIndexBadges(cell, members);
}
