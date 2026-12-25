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

export function positionOf(data, axis, item) {
  if (!item || item.state === 'out_of_scope') return {reason: '已离开作用域'};
  if (item.state !== 'ok' || !/^-?\d+$/.test(item.value ?? '') || data.state !== 'ok') return {reason: '值待确认'};
  const value = BigInt(item.value);
  const offset = value - BigInt(data.lowerBounds[axis] || 0);
  if (offset < 0n || offset >= BigInt(data.shape[axis] || 0)) {
    return {reason: axis === 1 && offset >= 0n && data.rowLengths?.includes(null) ? '行长未知' : '越界'};
  }
  return {offset: Number(offset), position: String(value)};
}

export function indexModel(variable, settings, snapshot, candidates) {
  const matrix = variable.data.kind === 'matrix';
  const auto = snapshot.indexAxes?.[variable.id] || (matrix ? [[], []] : [snapshot.indexAssociations?.[variable.id] || []]);
  settings.axisModes ||= matrix
    ? [0, 1].map(axis => ({fixed: [settings.axes[axis]].filter(Boolean), hidden: []}))
    : [{fixed: settings.manualIndices || settings.axes, hidden: settings.excludedIndices || []}];
  settings.indexMetadata ||= {};
  const available = candidates.filter(isIndexCandidate);
  const model = auto.map((ids, axis) => {
    const mode = settings.axisModes[axis] ||= {fixed: [], hidden: []};
    const choices = new Set([...available.map(item => item.id), ...ids, ...mode.fixed, ...mode.hidden, ...(settings.follow?.axis === axis ? [settings.follow.id] : [])]);
    return [...choices].map(id => {
      const item = snapshot.variables.find(item => item.id === id);
      if (item) settings.indexMetadata[id] = {name: item.name, indexColor: item.indexColor, kind: item.kind};
      const meta = item || settings.indexMetadata[id];
      const name = (meta?.name || id.split(':').at(-1)) + (meta?.kind === 'global' ? '（全局）' : '');
      const status = mode.fixed.includes(id) ? '固定' : mode.hidden.includes(id) ? '隐藏' : '自动';
      return {
        id, name, short: meta?.name || name, status, axis, value: item?.value,
        color: indexColor(meta), order: meta?.indexColor ?? Infinity,
        shown: status === '固定' || (status === '自动' && ids.includes(id)),
        ...positionOf(variable.data, axis, item)
      };
    }).sort((a, b) => a.order - b.order);
  });
  settings.linkedAxes = model.map(list => list.filter(item => item.shown).map(item => item.id));
  settings.axes = matrix ? settings.linkedAxes.map(ids => ids[0] || '') : settings.linkedAxes[0];
  if (!matrix) {
    settings.manualIndices = settings.axisModes[0].fixed;
    settings.excludedIndices = settings.axisModes[0].hidden;
  }
  return model;
}

function button(text, action, label, className) {
  const control = node('button', text, className);
  control.type = 'button';
  if (label) control.setAttribute('aria-label', label);
  control.addEventListener('click', event => {
    event.preventDefault();
    action();
  });
  return control;
}

function addGroup(target, members, open) {
  const {axis, position} = members[0];
  const group = button('', () => open(axis, position), `[${position}] 同一位置：${members.map(m => m.short).join('、')}`, 'index-pointer');
  group.dataset.position = position;
  group.dataset.axis = axis;
  group.dataset.indexId = members.map(m => m.id).join('|');
  group.title = members.map(m => m.name).join('、');
  const pair = members.length === 2 && members.every(m => m.short.length <= 2);
  for (const member of members.slice(0, pair ? 2 : 1)) {
    const badge = node('span', member.short, 'index-badge');
    badge.style.setProperty('--index-color', member.color);
    group.append(badge);
  }
  if (!pair && members.length > 1) group.append(node('span', '+' + (members.length - 1), 'index-count'));
  if (target.matches('.grid-axis')) target.prepend(group);
  else target.append(group);
}

export function indexControls(card, variable, settings, model, rerender, locate, follow) {
  const summary = card.querySelector('summary');
  const panel = node('div', undefined, 'index-panel');
  panel.popover = 'auto';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', variable.name + ' 的下标');
  card.append(panel);
  const count = axis => model[axis].filter(m => m.shown).length;
  const trigger = button('下标 · ' + model.flat().filter(m => m.shown).length, () => panel.matches(':popover-open') ? close() : open(settings.axis || 0), variable.name + ' 下标', 'index-trigger');
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.popoverTargetElement = panel;
  summary.append(trigger);
  const tracking = settings.follow;
  if (tracking) {
    const member = model[tracking.axis]?.find(m => m.id === tracking.id);
    const description = member?.reason ? ` · 暂停（${member.value ?? ''}${member.reason}）` : '';
    summary.append(button('跟随 ' + (member?.short || tracking.name) + description + ' ×', () => follow(null), '停止跟随', 'follow-stop'));
  }

  function close() {
    settings.indexOpen = false;
    panel.hidePopover();
    trigger.focus({preventScroll:true});
  }
  function choose(member, status) {
    const {id, axis} = member;
    const mode = settings.axisModes[axis];
    mode.fixed = mode.fixed.filter(value => value !== id);
    mode.hidden = mode.hidden.filter(value => value !== id);
    if (status === '固定') mode.fixed.push(id);
    if (status === '隐藏') mode.hidden.push(id);
    if (status === '隐藏' && tracking?.id === id && tracking.axis === axis) follow(null);
    else rerender();
  }
  function choice(member) {
    const row = node('div', undefined, 'index-choice');
    const text = [member.name, member.value, member.reason].filter(v => v != null).join(' ');
    const name = button(text, () => { close(); locate(member); }, '定位 ' + member.name, 'index-locate');
    name.disabled = !!member.reason;
    name.style.setProperty('--index-color', member.color);
    row.append(name);
    for (const mode of ['自动','固定','隐藏']) {
      const control = button(mode, () => choose(member, mode), mode + '下标 ' + member.name);
      control.setAttribute('aria-pressed', String(mode === member.status));
      row.append(control);
    }
    const active = tracking?.axis === member.axis && tracking.id === member.id;
    const track = button(active ? '停止' : '跟随', () => follow(active ? null : member), active ? '停止跟随 ' + member.name : '跟随 ' + member.name);
    track.disabled = !member.shown && !active;
    row.append(track);
    return row;
  }
  function draw() {
    const axis = settings.axis || 0;
    const position = settings.groupPosition;
    const head = node('div', undefined, 'index-toolbar');
    head.append(node('strong', variable.name + ' 的下标'), button('×', close, '关闭下标设置'));
    panel.replaceChildren(head);
    if (model.length === 2) {
      const tabs = node('div', undefined, 'index-tabs');
      tabs.setAttribute('role','tablist');
      for (const [i, label] of ['行下标', '列下标'].entries()) {
        const tab = button(label + ' · ' + count(i), () => open(i));
        tab.setAttribute('role','tab');
        tab.setAttribute('aria-selected', String(axis === i));
        tabs.append(tab);
      }
      panel.append(tabs);
    }
    if (position != null) {
      panel.append(button('本轴全部变量', () => open(axis)), node('h4', '同一位置 [' + position + ']'));
      panel.append(...model[axis].filter(m => m.shown && m.position === position).map(choice));
      return;
    }
    const toolbar = node('div', undefined, 'index-toolbar');
    const search = node('input');
    search.type = 'search';
    search.placeholder = '搜索变量';
    search.value = settings.indexSearch || '';
    const lists = node('div');
    function filter() {
      settings.indexSearch = search.value;
      lists.replaceChildren();
      for (const shown of [true, false]) {
        const rows = model[axis].filter(m => m.shown === shown && m.name.includes(search.value.trim()));
        lists.append(node('h4', (shown ? '正在显示' : '其他变量') + ' · ' + rows.length), ...rows.map(choice));
      }
    }
    search.addEventListener('input', filter);
    toolbar.append(search, button('恢复本轴自动', () => {
      settings.axisModes[axis] = {fixed: [], hidden: []};
      if (tracking?.axis === axis) follow(null);
      else rerender();
    }));
    panel.append(toolbar, lists);
    filter();
  }
  function open(axis, position) {
    settings.axis = axis;
    settings.groupPosition = position;
    settings.indexSearch = '';
    settings.indexOpen = true;
    display();
  }
  function display() {
    draw();
    if (!panel.matches(':popover-open')) panel.showPopover();
    const rect = trigger.getBoundingClientRect();
    const x = rect.left > panel.offsetWidth + 14 ? rect.left - panel.offsetWidth - 10 : Math.min(rect.left, innerWidth - panel.offsetWidth - 6);
    panel.style.left = Math.max(6, x) + 'px';
    panel.style.top = Math.max(6, Math.min(rect.bottom + 4, innerHeight - panel.offsetHeight - 6)) + 'px';
    trigger.setAttribute('aria-expanded', 'true');
  }
  panel.addEventListener('beforetoggle', event => {
    if (event.newState === 'closed' && panel.isConnected) {
      trigger.setAttribute('aria-expanded','false');
      settings.indexOpen = false;
    }
  });
  card.restorePanel = () => { if (settings.indexOpen && card.open) display(); };
  const hints = node('div', undefined, 'index-hints index-status');
  card.querySelector('.structure-scroll').before(hints);
  for (const list of model) {
    const groups = new Map();
    for (const member of list.filter(m => m.shown)) {
      const {position, axis, name, value, reason} = member;
      const target = position == null ? null : model.length === 2
        ? card.querySelector(`.grid-axis[data-axis="${axis}"][data-coordinate="${position}"]`)
        : card.querySelector(`.element[data-coordinates="${position}"]`)?.parentElement;
      if (target) {
        if (!groups.has(target)) groups.set(target, []);
        groups.get(target).push(member);
      } else if (!reason || reason === '越界') {
        const prefix = model.length === 2 ? (axis ? '列 ' : '行 ') : '';
        const text = prefix + name + ' = ' + value;
        const hint = reason ? node('span', text + ' · ' + reason) : button(text + ' ↗', () => locate(member), '定位下标 ' + name);
        hint.style.color = member.color;
        hints.append(hint);
      }
    }
    for (const [target, members] of groups) addGroup(target, members, open);
  }
}
