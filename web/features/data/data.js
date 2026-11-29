import { $, notice, node } from "../../shared/dom.js";
import { mergeIndices, isIndexCandidate, indexChoices, markerValues, drawMarkers, addIndexBadges, indexColor } from './index-markers.js';
import * as CellAccess from './cell-access.js';
export function createData({
  state,
  actions,
  client
}) {
  function presentationKey(id) {
    // scope 中是 GDB 的运行地址，重新编译后会变化；展示偏好按调用实例与源码声明位置匹配。
    const parts = String(id).split(':');
    return parts.length >= 6 && /^(?:global|f\d+)$/.test(parts[1]) ? [parts[1], parts.at(-2), parts.at(-1)].join(':') : String(id);
  }
  async function restorePresentation(result) {
    for (const variable of result.variables || []) {
      if (!variable.data) continue;
      const preset = state.presentationPresets.get(presentationKey(variable.id));
      if (!preset) continue;
      if (!state.restoredPresentations.has(variable.id)) {
        const axes = (preset.axes || []).map(id => (result.variables || []).find(item => presentationKey(item.id) === presentationKey(id))?.id || id);
        state.dataSettings.set(variable.id, {
          ...preset,
          axes,
          scrollLeft: 0,
          scrollTop: 0
        });
        state.restoredPresentations.add(variable.id);
      }
      const settings = state.dataSettings.get(variable.id);
      // for 下标可能晚于数组声明，保留待关联标识，出现时再映射至本次运行。
      // 从当前设置出发，避免覆盖老师后来手动取消或更换的关联。
      for (const key of ['axes', 'manualIndices', 'excludedIndices']) {
        if (settings[key]) settings[key] = settings[key].map(id => id ? (result.variables || []).find(item => presentationKey(item.id) === presentationKey(id))?.id || id : '');
      }
      if (preset.prefixApplied && variable.data.state === 'ok' && result.status === 'paused' && !state.restoredPrefixWindows.has(variable.id)) {
        if (variable.data.matrixWindow || variable.data.offset !== 0 || variable.data.limit !== preset.prefixLimit) {
          result = await client.request('/api/window', {
            sessionId: client.sessionId,
            runId: result.runId,
            variableId: variable.id,
            offset: 0,
            limit: preset.prefixLimit
          });
        }
        state.restoredPrefixWindows.add(variable.id);
      }
    }
    return result;
  }
  function renderData() {
    const container = $('data-views');
    const active = document.activeElement;
    const activeCard = active?.closest('.data-card');
    const focus = activeCard && container.contains(activeCard) ? {
      id: activeCard.dataset.variableId,
      control: [...activeCard.querySelectorAll('summary, input, select, button')].indexOf(active),
      draft: active.tagName === 'INPUT' ? active.value : null
    } : null;
    // 重建节点前保存老师的浏览位置；不因每一步刷新强行跟随下标。
    for (const card of container.querySelectorAll('.data-card')) {
      const settings = state.dataSettings.get(card.dataset.variableId);
      // 课例载入会替换设置对象，此时不能用上一课例的 DOM 覆盖新设置。
      if (!settings || card.viewSettings !== settings) continue;
      const scroll = card.querySelector('.structure-scroll');
      settings.open = card.open;
      settings.windowOpen = card.querySelector('.window-options').open;
      settings.scrollLeft = scroll.scrollLeft;
      settings.scrollTop = scroll.scrollTop;
    }
    const containerTop = container.scrollTop;
    const containerLeft = container.scrollLeft;
    const frames = (state.snapshot?.frames || []).filter(frame => frame.user);
    if (!frames.some(frame => frame.id === state.dataFrame)) state.dataFrame = null;
    const follow = node('option', '跟随当前调用帧');
    follow.value = '';
    $('data-frame').replaceChildren(follow, ...frames.map(frame => {
      const option = node('option', `${frame.level === 0 ? '当前 · ' : ''}${frame.function} · 第 ${frame.level + 1} 层`);
      option.value = frame.id;
      return option;
    }));
    $('data-frame').value = state.dataFrame || '';
    const selected = state.dataFrame ? frames.find(frame => frame.id === state.dataFrame) : frames[0];
    const items = (state.snapshot?.variables || []).filter(v => v.state !== 'out_of_scope');
    const local = items.filter(v => v.kind !== 'global' && v.frame === selected?.level && !v.shadowed);
    const global = items.filter(v => v.kind === 'global');
    $('frame-variables').hidden = !selected || selected.level === 0;
    document.querySelector('.locals-section').hidden = Boolean(selected?.level > 0);
    $('frame').textContent = selected?.function || '—';
    $('frame').title = selected ? `${selected.function} · 第 ${selected.level + 1} 层` : '';
    actions.variables('frame-locals', selected?.level > 0 ? local : [], '此帧暂无可见变量');
    const views = [...local, ...global].filter(v => v.data);
    const written = writtenIndices(views);
    container.replaceChildren(...views.map(variable => dataView(variable, [...local, ...global], written.get(variable.id))));
    for (const row of document.querySelectorAll('.variables-body [data-variable-id]')) {
      const linked = views.some(variable => ['array', 'vector', 'matrix'].includes(variable.data.kind) && state.dataSettings.get(variable.id)?.axes.includes(row.dataset.variableId));
      row.classList.toggle('index-variable', linked);
      if (linked) row.style.setProperty('--index-color', indexColor(items.find(item => item.id === row.dataset.variableId)));
      const binding = row.querySelector('.variable-binding');
      if (!binding) continue;
      const labels = [];
      for (const variable of views) {
        const axes = state.dataSettings.get(variable.id)?.axes || [];
        axes.forEach((id, axis) => {
          if (id !== row.dataset.variableId) return;
          labels.push(variable.data.kind === 'matrix' ? `${variable.name} · ${axis === 0 ? '行' : '列'}下标` : `下标 · ${variable.name}`);
        });
      }
      binding.textContent = labels.join(' · ');
      binding.title = binding.textContent;
    }
    if (!views.length) container.append(node('p', '—', 'empty'));
    for (const card of container.querySelectorAll('.data-card')) {
      const settings = state.dataSettings.get(card.dataset.variableId);
      const scroll = card.querySelector('.structure-scroll');
      scroll.scrollLeft = settings.scrollLeft || 0;
      scroll.scrollTop = settings.scrollTop || 0;
      if (focus?.id === card.dataset.variableId) {
        const control = card.querySelectorAll('summary, input, select, button')[focus.control];
        if (control) {
          if (focus.draft !== null) control.value = focus.draft;
          control.focus({
            preventScroll: true
          });
        }
      }
    }
    container.scrollTop = containerTop;
    container.scrollLeft = containerLeft;
    CellAccess.focus(container, state.snapshot, state.dataSettings);
  }
  function isNumericArrayZero(variable, element) {
    if (element.state !== 'ok' || element.value === null || variable.data.kind === 'string') return false;
    // 只确认内建数值元素；不能把 char 的 '0'、空指针或未知 typedef 当作数值零。
    const type = (variable.type || '').replace(/\b(?:const|volatile)\b/g, '').trim();
    const vector = type.match(/^std::(?:__debug::)?vector\s*<\s*([^,>]+)/);
    const elementType = (vector ? vector[1] : type.replace(/\[[^\]]*\]/g, '')).replace(/\s+/g, ' ').trim();
    if (!/^(?:(?:signed|unsigned)(?: (?:short(?: int)?|int|long(?: long)?(?: int)?))?|short(?: int)?|int|long(?: long)?(?: int)?|float|double|long double)$/.test(elementType)) return false;
    // 检查尾数本身全为零，避免 Number('1e-999') 下溢而误判。
    return /^[+-]?(?:0+(?:\.0*)?|\.0+)(?:[eE][+-]?\d+)?[fFlL]?$/.test(String(element.value).trim());
  }
  function writtenIndices(views) {
    const written = new Map(views.filter(variable => variable.data.kind === 'array' && !state.dataSettings.get(variable.id)?.validRange)
      .map(variable => [variable.id, new Set()]));
    if (!written.size) return written;
    const collect = snapshot => {
      for (const { variableId, coordinates } of snapshot.arrayAccess?.writes || []) {
        if (coordinates.length === 1) written.get(variableId)?.add(coordinates[0]);
      }
    };
    const snapshot = state.snapshot;
    for (const earlier of state.history) {
      if (earlier.runId === snapshot.runId && earlier.step < snapshot.step) collect(earlier);
    }
    collect(snapshot);
    return written;
  }
  function arrayRange(data, bounds, candidates) {
    const integer = text => /^-?\d+$/.test(text ?? '') ? BigInt(text) : null;
    const resolve = text => {
      const literal = integer(text);
      if (literal !== null) return literal;
      const variable = candidates.find(item => item.name === text);
      return variable?.state === 'ok' && isIndexCandidate(variable) ? integer(variable.value) : null;
    };
    const start = resolve(bounds.start);
    const end = resolve(bounds.end);
    const description = `有效范围 ${bounds.start}…${bounds.end}`;
    if (start === null || end === null) return { label: `${description} · 待确认` };
    const lower = BigInt(data.lowerBounds[0] || 0);
    const upper = lower + BigInt(data.total) - 1n;
    if (start < lower || start > upper + 1n || end < start - 1n || end > upper) return { label: `${description} · 不在数组容量内` };
    return {
      start, end,
      label: end < start ? '有效范围为空' : `有效范围 [${start}…${end}]`
    };
  }
  function arrayRangeControls(variable, settings, summary, label) {
    const options = node('details', undefined, 'range-options');
    options.open = Boolean(settings.rangeOpen);
    options.addEventListener('toggle', () => { if (options.isConnected) settings.rangeOpen = options.open; });
    options.append(node('summary', summary));
    const form = node('form', undefined, 'window-controls valid-range-controls');
    const bound = (name, value, placeholder) => {
      const input = node('input');
      input.value = value;
      input.placeholder = placeholder;
      input.maxLength = 64;
      input.spellcheck = false;
      input.setAttribute('aria-label', `${variable.name} 有效范围${name}`);
      return input;
    };
    const start = bound('起点', settings.validRange?.start ?? '1', '1');
    const end = bound('终点', settings.validRange?.end ?? '', '如 5 或 m');
    const apply = node('button', '应用有效范围');
    apply.type = 'submit';
    const clear = node('button', '恢复自动标记');
    clear.type = 'button';
    clear.disabled = !settings.validRange;
    const close = () => {
      settings.rangeOpen = options.open = false;
      options.querySelector('summary').focus({ preventScroll: true });
    };
    clear.addEventListener('click', () => {
      settings.validRange = undefined;
      close();
      renderData();
    });
    form.append(label('从 ', start), label('到 ', end), apply, clear);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const bounds = { start: start.value.trim(), end: end.value.trim() };
      if (![bounds.start, bounds.end].every(text => /^(?:-?\d+|[A-Za-z_]\w*)$/.test(text) && text.length <= 64)) {
        notice('有效范围的起点和终点须填写整数或整数变量名。');
        return;
      }
      settings.validRange = bounds;
      close();
      notice();
      renderData();
    });
    options.append(form);
    return options;
  }
  function label(text, control) {
    const result = node('label', text);
    result.append(control);
    return result;
  }
  function linearWindowOptions(variable, settings) {
    const data = variable.data;
    const windowControls = node('form', undefined, 'window-controls');
    const offset = node('input');
    offset.type = 'number';
    offset.min = '0';
    offset.max = String(Number.MAX_SAFE_INTEGER);
    offset.step = '1';
    offset.value = data.offset;
    offset.setAttribute('aria-label', variable.name + ' 窗口起点');
    const limit = node('input');
    limit.type = 'number';
    limit.min = '1';
    limit.max = '200';
    limit.step = '1';
    limit.value = data.limit;
    limit.setAttribute('aria-label', variable.name + ' 窗口大小');
    const prefixControls = node('form', undefined, 'window-controls prefix-controls');
    const prefix = node('input');
    prefix.type = 'number';
    prefix.min = '1';
    prefix.max = '200';
    prefix.step = '1';
    prefix.value = settings.prefixLimit;
    prefix.dataset.prefixLimit = '';
    prefix.setAttribute('aria-label', variable.name + ' 展示前几个元素');
    const prefixApply = node('button', `展示前 ${settings.prefixLimit} 个`);
    prefixApply.type = 'submit';
    prefix.addEventListener('input', () => {
      const count = Number(prefix.value);
      if (Number.isInteger(count) && count >= 1 && count <= 200) {
        settings.prefixLimit = count;
        prefixApply.textContent = `展示前 ${count} 个`;
      }
    });
    prefixControls.append(label('展示前 ', prefix), node('span', '个元素'), prefixApply);
    prefixControls.addEventListener('submit', event => {
      event.preventDefault();
      changeWindow(variable.id, { offset: 0, limit: Number(prefix.value) }, {
        prefix: true
      });
    });
    const apply = node('button', '应用窗口');
    apply.type = 'submit';
    windowControls.append(label('起点 ', offset), label('数量 ', limit), apply);
    for (const [text, start] of [['上一段', Math.max(0, data.offset - data.limit)], ['下一段', data.offset + data.limit]]) {
      const button = node('button', text);
      button.type = 'button';
      button.addEventListener('click', () => {
        if (start < data.total) changeWindow(variable.id, { offset: start, limit: data.limit });
      });
      windowControls.append(button);
    }
    windowControls.addEventListener('submit', event => {
      event.preventDefault();
      changeWindow(variable.id, { offset: Number(offset.value), limit: Number(limit.value) });
    });
    const windowOptions = node('details', undefined, 'window-options');
    windowOptions.open = Boolean(settings.windowOpen);
    const rangeLabel = data.elements.length ? `范围 ${data.offset}–${data.offset + data.elements.length - 1}` : '范围：暂无已读取元素';
    windowOptions.append(node('summary', rangeLabel), prefixControls, windowControls);
    return windowOptions;
  }
  function matrixWindowOptions(variable, settings) {
    const { matrixWindow, shape, lowerBounds } = variable.data;
    const { rowOffset, columnOffset, rows, columns } = matrixWindow;
    const origins = [rowOffset, columnOffset];
    const sizes = [rows, columns];
    const axes = ['行', '列'];
    const range = axes.map((axis, i) => {
      const start = lowerBounds[i] + origins[i];
      const end = lowerBounds[i] + Math.min(shape[i], origins[i] + sizes[i]) - 1;
      return `${axis} ${start === end ? start : `${start}–${end}`}`;
    }).join(' · ');
    if (rowOffset === 0 && columnOffset === 0 && shape[0] <= rows && shape[1] <= columns) {
      return node('span', range, 'window-options');
    }
    const details = node('details', undefined, 'window-options');
    details.open = Boolean(settings.windowOpen);
    const form = node('form', undefined, 'window-controls matrix-window-controls');
    const jump = (row, column) => changeWindow(variable.id, {
      matrixWindow: { ...matrixWindow, rowOffset: row, columnOffset: column }
    }, { locate: true });
    const inputs = axes.map((axis, i) => {
      const input = node('input');
      input.type = 'number';
      input.required = true;
      input.min = String(lowerBounds[i]);
      input.max = String(lowerBounds[i] + shape[i] - 1);
      input.value = String(lowerBounds[i] + origins[i]);
      input.setAttribute('aria-label', `${variable.name} ${axis}起点`);
      form.append(label(`${axis}起点 `, input));
      return input;
    });
    const apply = node('button', '跳转');
    apply.type = 'submit';
    form.append(apply);
    form.addEventListener('submit', event => {
      event.preventDefault();
      jump(...inputs.map((input, i) => input.valueAsNumber - lowerBounds[i]));
    });
    for (const [i, axis] of axes.entries()) {
      for (const [direction, name] of [[-1, '上'], [1, '下']]) {
        const button = node('button', `${name}几${axis}`);
        button.type = 'button';
        const start = origins[i] + direction * sizes[i];
        button.dataset.windowBoundary = String(direction < 0 ? origins[i] === 0 : start >= shape[i]);
        button.addEventListener('click', () => {
          const next = origins.slice();
          next[i] = Math.max(0, start);
          jump(...next);
        });
        form.append(button);
      }
    }
    details.append(node('summary', range), form);
    return details;
  }
  function dataView(variable, candidates, written) {
    const data = variable.data;
    const settings = state.dataSettings.get(variable.id) || {
      open: true,
      axes: []
    };
    if (!Number.isInteger(settings.prefixLimit) || settings.prefixLimit < 1 || settings.prefixLimit > 200) {
      settings.prefixLimit = Number.isInteger(data.limit) && data.limit >= 1 && data.limit <= 200 ? data.limit : 50;
    }
    const indexedSequence = data.kind === 'array' || data.kind === 'vector';
    const array = data.kind === 'array';
    const range = array && settings.validRange ? arrayRange(data, settings.validRange, candidates) : null;
    const membership = coordinate => {
      if (range?.start !== undefined) return coordinate >= range.start && coordinate <= range.end ? 'inside' : 'outside';
      return written?.has(coordinate) ? 'written' : '';
    };
    if (indexedSequence) mergeIndices(settings, state.snapshot, variable);
    state.dataSettings.set(variable.id, settings);
    const card = node('details', undefined, 'data-card');
    card.viewSettings = settings;
    card.dataset.structure = variable.name;
    card.dataset.variableId = variable.id;
    card.dataset.kind = data.kind;
    card.open = settings.open;
    card.addEventListener('toggle', () => {
      if (card.isConnected) settings.open = card.open;
    });
    const kind = { array: data.recordFields?.length ? '结构体数组' : '一维数组', vector: 'vector', string: '字符串' };
    const shape = data.kind === 'matrix' ? `二维数组 · ${data.shape[0]} 行 × ${data.shape[1]} 列` : `${kind[data.kind]} · 长度 ${data.total}`;
    const summary = node('summary', `${variable.name} · ${shape}${variable.kind === 'global' ? ' · 全局' : ''}`);
    const access = CellAccess.coordinates(state.snapshot?.arrayAccess, variable.id);
    CellAccess.appendUseNote(summary, access);
    card.append(summary);
    const content = node('div', undefined, 'data-content');
    card.append(content);
    if (data.note && data.kind !== 'string') content.append(node('p', data.note, 'data-note'));
    const tools = node('div', undefined, 'data-tools');
    tools.append(data.matrixWindow ? matrixWindowOptions(variable, settings) : linearWindowOptions(variable, settings));
    if (array) {
      const summary = range?.label ?? `有效范围 · ${written?.size ? `已写入 ${written.size} 格` : '暂无写入'}`;
      tools.append(arrayRangeControls(variable, settings, summary, label));
    }
    if (data.kind === 'string') {
      const display = node('select', undefined, 'character-mode');
      display.setAttribute('aria-label', variable.name + ' 字符显示方式');
      for (const [value, text] of [['character', '字符'], ['code', '编码']]) {
        const option = node('option', text);
        option.value = value;
        display.append(option);
      }
      display.value = settings.characterMode || 'character';
      display.addEventListener('change', () => {
        settings.characterMode = display.value;
        renderData();
      });
      tools.append(display);
      if (data.note) {
        const hint = node('span', 'ⓘ', 'character-info');
        hint.title = data.note;
        hint.tabIndex = 0;
        hint.setAttribute('aria-label', data.note);
        tools.append(hint);
      }
    }
    content.append(tools);
    const indexPositions = indexedSequence ? markerValues(state.snapshot, settings) : [];
    const axes = indexedSequence ? 0 : data.kind === 'matrix' ? 2 : 1;
    const values = [];
    const matrixMarkers = [];
    const selectors = node('div', undefined, 'index-controls');
    for (let axis = 0; axis < axes; axis++) {
      const select = node('select');
      select.setAttribute('aria-label', variable.name + (axes === 2 ? axis === 0 ? ' 行下标' : ' 列下标' : ' 下标'));
      const empty = node('option', '不关联');
      empty.value = '';
      select.append(empty);
      for (const item of candidates.filter(isIndexCandidate)) {
        const option = node('option', `${item.name}${item.kind === 'global' ? '（全局）' : ''} = ${actions.valueText(item)}`);
        option.value = item.id;
        select.append(option);
      }
      if (settings.axes[axis] && !candidates.some(v => v.id === settings.axes[axis])) {
        const missing = node('option', '原下标变量已离开作用域');
        missing.value = settings.axes[axis];
        select.append(missing);
      }
      select.value = settings.axes[axis] || '';
      select.addEventListener('change', () => {
        settings.axes[axis] = select.value;
        renderData();
        actions.controls();
      });
      selectors.append(label(axes === 2 ? axis === 0 ? '行下标 ' : '列下标 ' : '下标 ', select));
      const chosen = candidates.find(v => v.id === settings.axes[axis]);
      values.push(chosen?.state === 'ok' && /^-?\d+$/.test(chosen.value || '') ? BigInt(chosen.value) : null);
      if (data.kind === 'matrix' && values.at(-1) !== null) matrixMarkers.push({ id: chosen.id, variable: chosen });
    }
    if (!indexedSequence) tools.append(selectors);
    if (indexedSequence) tools.append(indexChoices(settings, candidates, renderData));
    const outside = values.some((value, axis) => value !== null && (value < BigInt(data.lowerBounds[axis] || 0) || value >= BigInt((data.lowerBounds[axis] || 0) + (data.shape[axis] || 0))));
    const indicators = values.map((value, axis) => {
      const chosen = candidates.find(v => v.id === settings.axes[axis]);
      return `${axes === 2 ? axis === 0 ? '行' : '列' : '下标'}：${value === null ? settings.axes[axis] ? '值未确认或已离开作用域' : '未关联' : `${chosen?.name || ''} = ${value}`}`;
    });
    const marker = node('p', indicators.join('；') + (outside ? ' → 越界（范围外）' : ''), 'index-status' + (outside ? ' out-of-range' : ''));
    marker.hidden = !outside && values.every(value => value === null) && !settings.axes.some(Boolean);
    if (!indexedSequence) content.append(marker);
    const windowInfo = `共 ${data.total} 项 · 已隐藏 ${data.hidden}`;
    const info = node('p', windowInfo, 'window-info');
    tools.append(info);
    const scroll = node('div', undefined, 'structure-scroll');
    const recordFields = data.kind === 'array' && data.recordFields?.length ? data.recordFields : null;
    const nativeArray = indexedSequence || data.kind === 'matrix';
    const grid = node('div', undefined, `element-grid ${nativeArray ? 'array-grid ' : ''}${data.kind === 'matrix' ? 'matrix-grid' : 'array-strip'}${recordFields ? ' record-array' : ''}${array ? ' array-index-tabs' : ''}`);
    const wrapCell = (cell, index) => {
      if (!nativeArray) return cell;
      const slot = node('div', undefined, 'array-slot');
      slot.append(cell);
      if (array) {
        const indexTab = node('span', undefined, 'array-index-tab');
        indexTab.append(index);
        slot.append(indexTab);
        if (cell.dataset.rangeState) slot.dataset.rangeState = cell.dataset.rangeState;
      }
      return slot;
    };
    // 只为实际读取到的坐标生成行列，极宽矩阵也不会创建整行空格子。
    const columns = [...new Set(data.elements.map(element => element.coordinates.at(-1)))].sort((a, b) => a - b);
    const rows = [...new Set(data.elements.map(element => element.coordinates[0]))].sort((a, b) => a - b);
    const tracks = coordinates => coordinates.flatMap((value, index) => index && value > coordinates[index - 1] + 1 ? [null, value] : [value]);
    const columnTracks = tracks(columns);
    const rowTracks = tracks(rows);
    if (data.kind === 'matrix') {
      grid.style.gridTemplateColumns = columnTracks.length ? `max-content repeat(${columnTracks.length}, minmax(var(--array-cell-min), max-content))` : 'max-content';
      grid.setAttribute('aria-label', variable.name + ' 二维数组行列逻辑视图');
      grid.append(node('span', '行 / 列', 'grid-axis'));
      for (const column of columnTracks) {
        const header = node('span', column === null ? '…' : '列 ' + column, 'grid-axis' + (column === null ? ' axis-gap' : ''));
        if (column === null) header.title = '中间列未在当前窗口读取';
        grid.append(header);
      }
      for (const row of rowTracks) {
        const header = node('span', row === null ? '…' : '行 ' + row, 'grid-axis' + (row === null ? ' axis-gap' : ''));
        if (row === null) header.title = '中间行未在当前窗口读取';
        header.style.gridRow = rowTracks.indexOf(row) * 2 + 3;
        header.style.gridColumn = 1;
        grid.append(header);
      }
      const loaded = new Set(data.elements.map(element => element.coordinates.join(',')));
      // 窗口可能在一行中间开始或结束，空位须区别于未初始化的已读取元素。
      for (const row of rows) for (const column of columns) {
        if (loaded.has(`${row},${column}`)) continue;
        const unread = node('span', '未读取', 'matrix-unread');
        unread.title = `[${row}][${column}] 不在当前读取窗口中`;
        unread.style.gridRow = rowTracks.indexOf(row) * 2 + 3;
        unread.style.gridColumn = columnTracks.indexOf(column) + 2;
        grid.append(unread);
      }
    }
    let marked = false;
    const rendered = [];
    const priorVariable = state.previous?.variables?.find(item => item.id === variable.id);
    const priorElements = new Map((priorVariable?.data?.elements || []).map(item => [item.coordinates.join(','), item]));
    for (const element of data.elements) {
      const prior = priorElements.get(element.coordinates.join(','));
      const confirmed = (prior || priorVariable?.state !== 'ok') && actions.becameKnown(element, prior);
      const cell = node('div', undefined, 'element' + (element.changed || element.added || confirmed ? ' changed' : '') + (element.state !== 'ok' ? ' unknown' : ''));
      if (!array && isNumericArrayZero(variable, element)) cell.classList.add('zero-value');
      const rangeState = membership(element.coordinates[0]);
      if (rangeState) cell.dataset.rangeState = rangeState;
      cell.dataset.index = element.index;
      cell.dataset.coordinates = element.coordinates.join(',');
      cell.dataset.variableId = variable.id;
      cell.dataset.value = element.value ?? '';
      cell.dataset.valueState = actions.valueState(element);
      const sequenceMarkers = indexedSequence ? indexPositions.filter(item => item.value !== null && item.value === BigInt(element.coordinates[0])) : [];
      const matches = data.kind === 'matrix'
        ? values.some(value => value !== null) && !outside && values.every((value, axis) => value === null || value === BigInt(element.coordinates[axis]))
        : sequenceMarkers.length > 0;
      if (sequenceMarkers.length) cell.dataset.indexProtected = 'true';
      if (matches) {
        cell.classList.add('indexed');
        marked = true;
      }
      const index = node('span', element.coordinates.map(v => '[' + v + ']').join(''), 'element-index');
      const value = node('strong', actions.valueText(element), 'element-value');
      if (recordFields && element.state === 'ok' && element.fieldValues?.length === recordFields.length) {
        value.classList.add('record-values');
        value.replaceChildren(...recordFields.map((field, offset) => {
          const fieldValue = node('span', undefined, 'record-field-value');
          fieldValue.title = `${field} = ${element.fieldValues[offset]}`;
          fieldValue.append(node('span', `${field}：`, 'record-field-name'), element.fieldValues[offset]);
          return fieldValue;
        }));
      }
      if (!array) cell.append(index);
      cell.append(value);
      if (data.kind === 'string' && element.state === 'ok') {
        const character = String(element.value ?? '').match(/^\s*([+-]?\d+)\s+('.*')$/s);
        if (character) {
          cell.querySelector('.element-value').textContent = settings.characterMode === 'code' ? character[1] : character[2];
          cell.title = `字符 ${character[2]} · 编码 ${character[1]}`;
        }
      }
      if (element.note) cell.title = element.note;
      if (element.state !== 'ok' && element.note?.startsWith('读取失败')) cell.querySelector('.element-value').textContent = '读取失败';
      if (element.added) cell.title = `本步新增；当前：${element.value}`;else if (element.changed) cell.title = `上一步：${element.previousValue}；当前：${element.value}`;else if (confirmed) cell.title = `${actions.valueText(prior)} → ${element.value}`;
      CellAccess.mark(cell, element.coordinates, access);
      const slot = wrapCell(cell, index);
      if (data.kind === 'matrix') {
        slot.style.gridRowStart = rowTracks.indexOf(element.coordinates[0]) * 2 + 2;
        slot.style.gridColumn = columnTracks.indexOf(element.coordinates[1]) + 2;
        if (matches) addIndexBadges(cell, matrixMarkers);
      }
      rendered.push({
        element,
        cell,
        slot
      });
    }
    // 折叠只依据本次实际读取的相邻元素，不推断窗口外的值，也不遮挡读写和下标。
    settings.expandedRuns ||= [];
    const foldable = ({
      element,
      cell
    }) => element.state === 'ok' && element.value !== null && element.value !== undefined && !cell.matches('.changed, .indexed, [data-index-protected]') && !CellAccess.isMarked(cell);
    for (let start = 0; start < rendered.length;) {
      let end = start + 1;
      if (data.kind !== 'matrix' && data.kind !== 'string' && foldable(rendered[start])) {
        while (end < rendered.length && foldable(rendered[end]) && rendered[end].element.index === rendered[end - 1].element.index + 1 && rendered[end].element.value === rendered[start].element.value && rendered[end].cell.dataset.rangeState === rendered[start].cell.dataset.rangeState) end++;
      }
      if (end - start >= 6) {
        const first = rendered[start + 1].element.coordinates[0];
        const last = rendered[end - 2].element.coordinates[0];
        const runKey = `${first}:${last}:${rendered[start].element.value}`;
        const expanded = settings.expandedRuns.includes(runKey);
        const fold = node('button', undefined, 'element repeat-fold' + (expanded ? ' expanded' : ''));
        fold.type = 'button';
        fold.dataset.foldRange = `${first},${last}`;
        const description = `${expanded ? '收起' : '展开'} [${first}…${last}] 的 ${end - start - 2} 个相同值：${rendered[start].element.value}`;
        fold.title = description;
        fold.setAttribute('aria-label', description);
        fold.setAttribute('aria-expanded', String(expanded));
        if (array && rendered[start].cell.dataset.rangeState) fold.dataset.rangeState = rendered[start].cell.dataset.rangeState;
        const index = node('span', `[${first}…${last}]`, 'element-index');
        if (!array) fold.append(index);
        fold.append(node('span', '⋯', 'fold-symbol'));
        fold.addEventListener('click', () => {
          settings.expandedRuns = expanded ? settings.expandedRuns.filter(key => key !== runKey) : [...settings.expandedRuns, runKey];
          renderData();
        });
        grid.append(rendered[start].slot, wrapCell(fold, index));
        if (expanded) for (let index = start + 1; index < end - 1; index++) grid.append(rendered[index].slot);
        grid.append(rendered[end - 1].slot);
      } else {
        for (let index = start; index < end; index++) grid.append(rendered[index].slot);
      }
      start = end;
    }
    if (!outside && values.some(value => value !== null) && !marked && data.state === 'ok') marker.append(' → 位于当前窗口之外');
    scroll.append(grid);
    content.append(scroll);
    if (indexedSequence) drawMarkers(card, variable, indexPositions, offset => changeWindow(variable.id, { offset, limit: data.limit }, { locate: true }));
    if (!data.elements.length) content.append(node('p', data.state === 'ok' ? '当前容器为空。' : data.note || '无法可靠读取元素。', 'empty'));
    return card;
  }
  function resetScroll(variableId) {
    const settings = state.dataSettings.get(variableId);
    if (settings) settings.scrollLeft = settings.scrollTop = 0;
    const card = [...$('data-views').querySelectorAll('.data-card')].find(item => item.dataset.variableId === variableId);
    const scroll = card?.querySelector('.structure-scroll');
    if (scroll) scroll.scrollLeft = scroll.scrollTop = 0;
  }
  async function changeWindow(variableId, window, {
    prefix = false,
    locate = false
  } = {}) {
    if (state.busy || state.stopping || state.playing || !state.snapshot || state.uncertain) return;
    const { offset, limit, matrixWindow } = window;
    if (!matrixWindow && (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 200)) {
      notice('窗口起点须为非负整数，数量须为 1–200。');
      return;
    }
    const historical = state.historyIndex < state.history.length - 1 || state.snapshot.status !== 'paused';
    if (historical) {
      const snapshot = structuredClone(state.snapshot);
      const variable = snapshot.variables.find(item => item.id === variableId);
      if (!variable?.data) return;
      const data = variable.data;
      const cache = snapshot.observations?.[variableId] || Object.fromEntries(data.elements.map(item => [item.coordinates.join(','), item]));
      data.elements = [];
      const [height, width] = data.shape;
      const [rowBase = 0, columnBase = 0] = data.lowerBounds;
      const append = (index, coordinates) => {
        data.elements.push(cache[coordinates.join(',')] || { index, coordinates, state: 'unavailable', value: null, note: '该暂停点未记录此元素', changed: false, previousValue: null });
      };
      if (matrixWindow) {
        const { rowOffset, columnOffset, rows, columns } = matrixWindow;
        data.matrixWindow = matrixWindow;
        data.offset = rowOffset * width + columnOffset;
        data.limit = rows * columns;
        for (let row = rowOffset; row < Math.min(height, rowOffset + rows); row++) {
          for (let column = columnOffset; column < Math.min(width, columnOffset + columns); column++) {
            append(row * width + column, [row + rowBase, column + columnBase]);
          }
        }
      } else {
        data.offset = Math.min(offset, Math.max(0, data.total - 1));
        data.limit = limit;
        for (let index = data.offset; index < Math.min(data.total, data.offset + limit); index++) {
          append(index, data.shape.length === 2
            ? [Math.floor(index / width) + rowBase, index % width + columnBase]
            : [index + rowBase]);
        }
      }
      data.hidden = data.total - data.elements.length;
      state.snapshot = snapshot;
      if (locate) resetScroll(variableId);
      actions.render();
      return;
    }
    state.busy = true;
    const version = state.revision;
    const runId = state.snapshot.runId;
    actions.controls();
    try {
      const result = await client.request('/api/window', {
        sessionId: client.sessionId,
        runId,
        variableId,
        ...window
      });
      if (version === state.revision && result.runId === state.snapshot?.runId) {
        const currentSettings = state.dataSettings.get(variableId);
        if (currentSettings) currentSettings.prefixApplied = prefix;
        const settings = state.dataSettings.get(variableId);
        if ((prefix || locate) && settings) {
          if (prefix) settings.prefixLimit = limit;
          // 应用“前 X 个”是明确定位操作；普通单步仍保留老师浏览位置。
          resetScroll(variableId);
        }
        actions.remember(result);
        actions.render();
      }
    } catch (error) {
      if (version === state.revision) {
        notice(error.message);
        if (error.disconnected) state.uncertain = true;
      }
    } finally {
      state.busy = false;
      actions.controls();
    }
  }
  return {
    presentationKey,
    restorePresentation,
    renderData
  };
}
