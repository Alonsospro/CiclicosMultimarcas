// Management reports built only from the frozen dashboard snapshot:
// one document per center and a separate consolidated document.
// Charts are plain HTML boxes, or SVG styled only through attributes, because the PDF export cannot read CSS inside SVG.
(function () {
  const LEVELS = {
    perfect: { key: 'perfect', icon: '★', label: 'Perfecto cumplimiento', rank: 3 },
    ok: { key: 'ok', icon: '✓', label: 'Cumplimiento', rank: 2 },
    min: { key: 'min', icon: '▲', label: 'Mínimo de cumplimiento', rank: 1 },
    no: { key: 'no', icon: '✕', label: 'No cumple', rank: 0 }
  };
  const NO_DATA = { key: 'nil', icon: '–', label: 'Sin datos', rank: -1 };
  const CAUSES = {
    multiple: { label: 'En varias ubicaciones', rule: 'Dentro de un mismo almacén, el código aparece en más de una ubicación.', color: '#2a7de1' },
    format: { label: 'Ubicación con formato no válido', rule: 'La ubicación no tiene los 10 caracteres de letras y números.', color: '#f07030' },
    none: { label: 'Sin ubicación principal', rule: 'El código no tiene ninguna ubicación registrada.', color: '#d89c00' },
    additional: { label: 'Solo en ubicación adicional', rule: 'Tiene una sola ubicación, pero no es la principal.', color: '#e0559a' }
  };
  const CAUSE_KEYS = Object.keys(CAUSES);

  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const num = value => Number.isFinite(Number(value)) ? Number(value) : 0;
  const qty = value => Math.round(num(value)).toLocaleString('es-BO');
  const decimal = value => num(value).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const bs = value => `Bs ${decimal(value)}`;
  // Truncated so a value below a threshold never prints as if it had reached it.
  const pct = value => value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
    ? 'No disponible' : `${(Math.floor(Number(value) * 100) / 100).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
  const ratio = (part, whole) => {
    if (part === null || part === undefined || part === '' || whole === null || whole === undefined || whole === '') return null;
    const numerator = Number(part), denominator = Number(whole);
    return Number.isFinite(numerator) && Number.isFinite(denominator) && denominator > 0
      ? Math.min(100, Math.max(0, numerator / denominator * 100)) : null;
  };
  const level = value => value === null || value === undefined ? NO_DATA
    : value >= 100 ? LEVELS.perfect : value >= 98 ? LEVELS.ok : value >= 95 ? LEVELS.min : LEVELS.no;
  const worst = values => values.some(value => value === null) ? NO_DATA
    : values.map(level).sort((a, b) => a.rank - b.rank)[0];
  const chip = lvl => `<span class="mr-chip lvl-${lvl.key}">${lvl.icon} ${esc(lvl.label.toUpperCase())}</span>`;
  const width = (value, max, size) => max > 0 ? Math.max(value > 0 ? 2 : 0, value / max * size) : 0;
  const hbar = (value, max, size, color, label) => `<div class="mr-ibar"><i style="width:${width(value, max, size)}px;background:${color}"></i>${label}</div>`;
  // Chart palette of the NIBOL model: white cards, flat colors, red/amber/green for the compliance scale.
  const RED = '#e04040', BLUE = '#2a7de1', AMBER = '#d89c00', GRAY = '#b9c0c9';
  const PALETTE = ['#2a7de1', '#f07030', '#0aa889', '#d89c00', '#e0559a', '#7b5cd6'];
  const REST = '#9aa3ae', INK = '#1a1a1a';
  const SCALE = { red: '#e04040', amber: '#f5b400', green: '#18a53a' };
  const LEVEL_COLORS = { perfect: SCALE.green, ok: SCALE.green, min: SCALE.amber, no: SCALE.red, forced: '#8a93a3', nil: '#8a93a3' };
  const sum = (list, getter) => list.reduce((total, item) => total + num(getter(item)), 0);

  // A center's numbers, always derived from its quantities.
  function indicators(group) {
    const value = num(group.value), short = num(group.shortage?.cost), surplus = num(group.surplus?.cost);
    const first = group.firstCount ? num(group.firstCount.shortage?.cost) + num(group.firstCount.surplus?.cost) : null;
    // Line by line, never below zero: a surplus larger than its own line takes nothing from the lines that matched.
    const valueExact = group.valueExact ?? Math.max(0, value - short - surplus);
    const valueExact1 = first === null ? null : (group.valueExact1 ?? Math.max(0, value - first));
    return {
      units: ratio(group.unitsExact, group.units), units1: ratio(group.unitsExact1, group.units),
      codes: ratio(group.skusExact, group.skus), codes1: ratio(group.skusExact1, group.skus),
      money: ratio(valueExact, value), money1: valueExact1 === null ? null : ratio(valueExact1, value),
      eru: ratio(group.eru?.exact, group.eru?.evaluated),
      valueExact, valueExact1
    };
  }
  // A forced close keeps its real percentages and says so, but is not judged as a failure to comply.
  const FORCED = { key: 'forced', icon: '⚑', label: 'Cierre forzado', rank: 0 };
  const forcedLines = group => (group.durations || []).reduce((total, row) => total + num(row.forcedLines), 0);
  const result = group => {
    const i = indicators(group), lvl = worst([i.units, i.codes, i.money]);
    return lvl.key === 'no' && forcedLines(group) ? FORCED : lvl;
  };

  // Half-circle gauge of the NIBOL scale, from 80% to 100%: red below 95, amber to 98, green from 98.
  // The needle is the close; the short outer mark, the first count. Drawn with SVG attributes only.
  function gauge(value, first = null) {
    const min = 80, max = 100, cx = 85, cy = 76, r = 58, band = 16;
    const angle = v => Math.PI * (1 - (Math.min(max, Math.max(min, v)) - min) / (max - min));
    const at = (a, radius) => [(cx + radius * Math.cos(a)).toFixed(1), (cy - radius * Math.sin(a)).toFixed(1)];
    const arc = (from, to, color) => { const [x1, y1] = at(angle(from), r), [x2, y2] = at(angle(to), r); return `<path d="M${x1} ${y1} A${r} ${r} 0 0 1 ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="${band}"/>`; };
    const cut = v => { const [x1, y1] = at(angle(v), r - band / 2 - 1), [x2, y2] = at(angle(v), r + band / 2 + 1); return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#ffffff" stroke-width="2.5"/>`; };
    const font = 'font-family="Inter, Segoe UI, Arial, sans-serif"';
    const tick = first === null || first === undefined ? '' : (() => { const [x1, y1] = at(angle(first), r + band / 2 + 1), [x2, y2] = at(angle(first), r + band / 2 + 8); return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#6b6b6b" stroke-width="2.5"/>`; })();
    const needle = value === null || value === undefined ? '' : (() => { const [x, y] = at(angle(value), r - 12); return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="6" fill="#ffffff" stroke="${INK}" stroke-width="3"/>`; })();
    return `<svg class="mr-gauge-svg" width="170" height="96" viewBox="0 0 170 96" xmlns="http://www.w3.org/2000/svg">${arc(80, 95, SCALE.red)}${arc(95, 98, SCALE.amber)}${arc(98, 100, SCALE.green)}${cut(95)}${cut(98)}${tick}${needle}<text x="${cx - r}" y="${cy + 18}" text-anchor="middle" font-size="10" fill="#6b6b6b" ${font}>80</text><text x="${cx + r}" y="${cy + 18}" text-anchor="middle" font-size="10" fill="#6b6b6b" ${font}>100</text></svg>`;
  }
  const statusLine = lvl => `<span class="mr-status"><i style="background:${LEVEL_COLORS[lvl.key] || REST}"></i>${esc(lvl.label)}</span>`;
  const SWATCH = { 'top-short': RED, 'top-surplus': BLUE, 'top-damage': AMBER };
  // An indicator with a level is a gauge; any other figure is a plain number on the beige strip.
  const kpi = ({ label, value, status, pair, line, sub, cls }) => status
    ? `<div class="mr-kpi mr-gauge"><span class="mr-kpi-label">${esc(label)}</span>${gauge(pair ? pair[1] : null, pair ? pair[0] : null)}<strong>${value}</strong>${statusLine(status)}<span class="mr-qty">${line}</span>${sub ? `<small>${sub}</small>` : ''}</div>`
    : `<div class="mr-kpi mr-stat ${cls || ''}"><span class="mr-kpi-label">${SWATCH[cls] ? `<i style="background:${SWATCH[cls]}"></i>` : ''}${esc(label)}</span><strong>${value}</strong><span class="mr-qty">${line}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;

  // One bar split in parts, then one row per part with its amount and share: the model's "where the time went".
  function shareBar(items, { note = '', empty = 'Sin montos para mostrar.' } = {}) {
    const parts = items.filter(item => num(item.value) > 0);
    const total = sum(parts, item => item.value);
    if (!total) return `<p class="mr-more">${esc(empty)}</p>`;
    const share = item => `${Math.round(item.value / total * 100)} %`;
    return `<div class="mr-share"><div class="mr-share-bar">${parts.map(item => `<i style="flex:${item.value} 1 0;background:${item.color}"></i>`).join('')}</div><div class="mr-share-list">${parts.map(item => `<div><span><i style="background:${item.color}"></i><b>${esc(item.label)}</b>${item.desc ? ` <small>${esc(item.desc)}</small>` : ''}</span><b class="num">${item.text ?? decimal(item.value)}</b><span class="num mr-more">${share(item)}</span></div>`).join('')}</div>${note ? `<p class="mr-more">${note}</p>` : ''}</div>`;
  }

  const shade = (value, max, hue) => {
    const t = max > 0 ? Math.sqrt(value / max) : 0, mix = (a, b) => Math.round(a + (b - a) * t);
    const stops = hue === 'blue' ? [[234, 28], [242, 90], [252, 170]] : [[252, 170], [236, 32], [236, 44]];
    return `background:rgb(${mix(...stops[0])},${mix(...stops[1])},${mix(...stops[2])});color:${t > .55 ? '#fff' : '#172033'}`;
  };
  // Rows hold money per class; only classes that exist become columns.
  function heat(rows, side, hue, firstHeader) {
    const classes = [...new Set(rows.flatMap(row => Object.keys(row.cells)))].sort();
    if (!classes.length) return '<p class="mr-more">Sin montos para mostrar.</p>';
    const cell = (row, name) => num(row.cells[name]?.[side]);
    const max = Math.max(...rows.flatMap(row => classes.map(name => cell(row, name))));
    return `<table class="mr-heat"><thead><tr><th>${esc(firstHeader)}</th>${classes.map(name => `<th>Clase ${esc(name)}</th>`).join('')}<th class="num">Total</th></tr></thead><tbody>${rows.map(row => `<tr><th>${esc(row.name)}</th>${classes.map(name => `<td style="${shade(cell(row, name), max, hue)}">${decimal(cell(row, name))}</td>`).join('')}<td class="num mr-strong">${decimal(sum(classes, name => cell(row, name)))}</td></tr>`).join('')}</tbody><tfoot><tr><th>Total</th>${classes.map(name => `<td class="mr-center">${decimal(sum(rows, row => cell(row, name)))}</td>`).join('')}<td class="num">${decimal(sum(rows, row => sum(classes, name => cell(row, name))))}</td></tr></tfoot></table>`;
  }

  const causeLegend = `<div class="mr-legend">${CAUSE_KEYS.map(key => `<span><i style="background:${CAUSES[key].color}"></i>${esc(CAUSES[key].label)}</span>`).join('')}</div>`;
  const stack = (causes, max, size) => {
    const total = sum(CAUSE_KEYS, key => causes[key]);
    return `<div class="mr-stack" style="width:${width(total, max, size)}px">${CAUSE_KEYS.filter(key => causes[key] > 0).map(key => `<i style="flex:${causes[key]} 1 0;background:${CAUSES[key].color}"></i>`).join('')}</div>`;
  };
  function causeTable(eru) {
    const loss = sum(CAUSE_KEYS, key => eru.causes[key]), max = Math.max(...CAUSE_KEYS.map(key => eru.causes[key]));
    const points = value => (eru.evaluated > 0 ? value / eru.evaluated * 100 : 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const rows = CAUSE_KEYS.slice().sort((a, b) => eru.causes[b] - eru.causes[a]).map(key => `<tr><td class="mr-strong mr-nowrap">${esc(CAUSES[key].label)}</td><td>${esc(CAUSES[key].rule)}</td><td>${hbar(eru.causes[key], max, 170, CAUSES[key].color, qty(eru.causes[key]))}</td><td class="num">${loss ? Math.round(eru.causes[key] / loss * 100) : 0}%</td><td class="num">− ${points(eru.causes[key])}</td></tr>`).join('');
    return `<table><thead><tr><th>Causa</th><th>Qué significa</th><th>Afectados</th><th class="num">% de la baja</th><th class="num">Puntos que resta</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td colspan="2">Total con baja (código por almacén)</td><td>${qty(loss)} de ${qty(eru.evaluated)}</td><td class="num">${loss ? '100' : '0'}%</td><td class="num">− ${points(loss)}</td></tr></tfoot></table>`;
  }

  const scaleLegend = `<div class="mr-legend">${Object.values(LEVELS).slice().reverse().map(lvl => `<span><i class="lvl-${lvl.key}"></i>${lvl.key === 'no' ? 'Menos de 95%: no cumple' : lvl.key === 'min' ? '95% a menos de 98%: mínimo' : lvl.key === 'ok' ? '98% o más: cumplimiento' : '100%: perfecto'}</span>`).join('')}</div>`;

  const sheet = (title, right, body, footer, label, subtitle) => `<section class="mr-sheet" aria-label="${esc(label || title)}"><header class="mr-band"><b>${esc(title)}${subtitle ? `<small>${esc(subtitle)}</small>` : ''}</b><span>${right}</span></header><div class="mr-body">${body}</div><footer class="mr-foot"><span>${footer}</span><span class="mr-page-no"></span></footer></section>`;
  const panel = (title, content, cls = '') => `<section class="mr-panel ${cls}"><h3>${esc(title)}</h3>${content}</section>`;

  const differences = list => {
    const final = item => num(item.diferenciaFinal ?? item.diferencia);
    const cost = item => Math.abs(num(item.costoDiferenciaFinal ?? item.costoDiferencia));
    return {
      final, cost,
      shortages: list.filter(item => final(item) < 0).sort((a, b) => cost(b) - cost(a)),
      surpluses: list.filter(item => final(item) > 0).sort((a, b) => cost(b) - cost(a)),
      damaged: list.filter(item => num(item.malEstadoFinal ?? item.malEstado) > 0).sort((a, b) => num(b.costoMalEstadoFinal) - num(a.costoMalEstadoFinal))
    };
  };
  const physical = (item, final) => item.stockFisicoFinal ?? (item.stockSistema === undefined ? null : num(item.stockSistema) + final(item));
  const justification = item => item.justificacion || item.comentarioJustificacion || item.Comentario_Justificacion || item.Razon || item.Comentario || 'Sin justificación registrada';
  // The difference shown is what really remains; this says how much of the counted one was explained.
  const justifiedPart = item => num(item.cantidadJustificada) > 0 && num(item.diferenciaFinal ?? item.diferencia) !== 0 ? `Justificado ${qty(item.cantidadJustificada)} de ${qty(Math.abs(num(item.diferenciaContada)))}. ` : '';

  // What the first count found, split in what the recount resolved and what remains at the close.
  function moneyPanel(title, first, close, unit, value, color) {
    const firstCost = num(first.cost), closeCost = num(close.cost), resolved = Math.max(0, firstCost - closeCost);
    const bar = shareBar([
      { label: 'Resuelto', desc: 'en el reconteo', value: resolved, color: GRAY, text: decimal(resolved) },
      { label: 'Cierre', desc: 'sigue pendiente', value: closeCost, color, text: decimal(closeCost) }
    ], { note: `Primer conteo: ${bs(firstCost)}`, empty: 'Sin montos en el primer conteo ni al cierre.' });
    return panel(title, `${bar}<div class="mr-figure"><b>${bs(closeCost)}</b><span>${qty(close.lines)} ${unit} · ${qty(close.units)} unidades · ${value > 0 ? pct(closeCost / value * 100) : 'No disponible'} del valor</span></div>`);
  }
  function breakdownTable(first, groups, total) {
    const maxS = Math.max(...groups.map(g => g.shortage.cost), 1), maxP = Math.max(...groups.map(g => g.surplus.cost), 1);
    const row = g => { const i = indicators(g); return `<td class="num">${qty(g.skusExact)} / ${qty(g.skus)}</td><td class="num">${pct(i.codes)}</td><td class="num">${qty(g.unitsExact)} / ${qty(g.units)}</td><td class="num">${pct(i.units)}</td><td class="num">${qty(g.shortage.lines)}</td><td class="num">${qty(g.shortage.units)}</td>`; };
    return `<table data-split><thead><tr><th></th><th class="mr-group" colspan="2">Códigos correctos</th><th class="mr-group" colspan="2">Unidades correctas</th><th class="mr-group" colspan="3">Faltantes</th><th class="mr-group" colspan="3">Sobrantes</th><th></th></tr><tr><th>${esc(first)}</th><th class="num">Cant.</th><th class="num">%</th><th class="num">Cant.</th><th class="num">%</th><th class="num">Líneas</th><th class="num">Unid.</th><th>Bs</th><th class="num">Líneas</th><th class="num">Unid.</th><th>Bs</th><th class="num">Averías Bs</th></tr></thead><tbody>${groups.map(g => `<tr><td class="mr-strong">${esc(g.name)}</td>${row(g)}<td>${hbar(g.shortage.cost, maxS, 45, RED, decimal(g.shortage.cost))}</td><td class="num">${qty(g.surplus.lines)}</td><td class="num">${qty(g.surplus.units)}</td><td>${hbar(g.surplus.cost, maxP, 45, BLUE, decimal(g.surplus.cost))}</td><td class="num">${decimal(g.damage.cost)}</td></tr>`).join('')}</tbody><tfoot><tr><td>Total</td>${row(total)}<td>${decimal(total.shortage.cost)}</td><td class="num">${qty(total.surplus.lines)}</td><td class="num">${qty(total.surplus.units)}</td><td>${decimal(total.surplus.cost)}</td><td class="num">${decimal(total.damage.cost)}</td></tr></tfoot></table>`;
  }
  // How a group started per system and how it closed. Shortages and surpluses stay apart.
  const closingUnits = g => g.units - g.shortage.units + g.surplus.units;
  const closingValue = g => g.value - g.shortage.cost + g.surplus.cost;
  const MOVEMENT_NOTE = 'Cubre los códigos revisados en cada inventario. Cierre = inicio − faltantes + sobrantes al cierre; lo justificado no queda como diferencia.';
  function movementTable(first, groups, total) {
    const row = (name, g, cls = '') => `<tr class="${cls}"><td class="mr-strong">${esc(name)}</td><td class="num">${qty(g.skus)}</td><td class="num">${qty(g.units)}</td><td class="num">${decimal(g.value)}</td><td class="num">${qty(g.shortage.units)}</td><td class="num">${decimal(g.shortage.cost)}</td><td class="num">${qty(g.surplus.units)}</td><td class="num">${decimal(g.surplus.cost)}</td><td class="num">${qty(closingUnits(g))}</td><td class="num">${decimal(closingValue(g))}</td></tr>`;
    return `<table data-split><thead><tr><th></th><th class="mr-group" colspan="3">Inicio según sistema</th><th class="mr-group" colspan="2">Faltantes</th><th class="mr-group" colspan="2">Sobrantes</th><th class="mr-group" colspan="2">Cierre</th></tr><tr><th>${esc(first)}</th><th class="num">Códigos</th><th class="num">Unid.</th><th class="num">Bs</th><th class="num">Unid.</th><th class="num">Bs</th><th class="num">Unid.</th><th class="num">Bs</th><th class="num">Unid.</th><th class="num">Bs</th></tr></thead><tbody>${groups.map(g => row(g.name, g)).join('')}${row('Total', total, 'mr-strong')}</tbody></table>`;
  }
  const DURATION_NOTE = 'Tiempo desde el primer registro hasta el último ingresado: conteo, reconteo o justificación. Los días son de calendario, en hora de Bolivia.';
  function durationTable(rows, showCenter) {
    return `<table data-split><thead><tr>${showCenter ? '<th>Centro</th>' : ''}<th>Inventario</th><th>Primer registro</th><th>Último registro</th><th>Tiempo</th><th>Días</th></tr></thead><tbody>${rows.map(row => `<tr>${showCenter ? `<td class="mr-strong">${esc(row.centerName || row.center)}</td>` : ''}<td>${esc(row.inventoryName)}${row.forcedLabel ? ` · ${esc(row.forcedLabel)}` : ''}</td><td>${esc(row.startLabel)}</td><td>${esc(row.endLabel)}${row.lastEntry ? ` · ${esc(row.lastEntry)}` : ''}</td><td class="mr-strong">${esc(row.timeLabel)}</td><td>${esc(row.dayLabel)}</td></tr>`).join('') || `<tr><td colspan="${showCenter ? 6 : 5}">No disponible</td></tr>`}</tbody></table>`;
  }
  // The three indicators of a closure, the same rule as the current cut.
  // Closures read before these fields existed only know their units.
  const closureIndicators = closure => ({
    units: ratio(closure.exactUnits, closure.totalUnits) ?? (closure.eri === null || closure.eri === undefined ? null : num(closure.eri)),
    codes: ratio(closure.exactCodes, closure.totalCodes),
    money: ratio(closure.exactValue, closure.totalValue)
  });
  // Closures of the same type before the current cut, oldest first. Only what the dashboard already read.
  function earlierClosures(c) {
    const history = c.history || [];
    const inCut = closure => (c.inventories || []).includes(closure.id);
    const firstInCut = history.findIndex(inCut);
    const before = firstInCut >= 0 ? history.slice(0, firstInCut) : history;
    const type = (firstInCut >= 0 ? history[firstInCut] : history[history.length - 1])?.type;
    return before.filter(closure => closure.type === type).map(closureIndicators);
  }
  // State of all centers: one line chart with the three indicators of each center at its close, in the
  // monthly report style, and a short table with one row per center and its earlier inventories.
  function statusChart(rows, pending) {
    // A forced close is not judged as a failure, on any of its indicators.
    const lineLevel = (row, value) => { const lvl = level(value); return row.lvl.key === 'forced' && lvl.key === 'no' ? FORCED : lvl; };
    const lowestOf = values => values.some(value => value === null || value === undefined) ? null : Math.min(...values);
    const byCode = rows.slice().sort((a, b) => String(a.code).localeCompare(String(b.code), 'es', { numeric: true }));
    const valueOf = (row, key) => row.lines.find(item => item.key === key)?.value ?? null;
    // Only the final result of each center: the lowest of its three indicators, without the breakdown.
    const resultOf = row => lowestOf(['units', 'codes', 'money'].map(key => valueOf(row, key)));
    const results = byCode.map(resultOf);
    const series = [{ key: 'result', label: 'Resultado', color: '#2a7de1', labels: true, marks: true, width: 2.5, values: results,
      tips: byCode.map((row, index) => `${row.name} · resultado: ${pct(results[index])}`) }];
    const chart = rows.length ? lineChart({ categories: byCode.map(row => row.code), series, height: 215 }) : '';
    const earlier = row => row.earlier.length
      // A closure read before codes and value were kept still has its units.
      ? row.earlier.map(closure => { const known = [closure.units, closure.codes, closure.money].filter(value => value !== null && value !== undefined); return known.length ? Math.min(...known) : null; })
        .filter(value => value !== null).map(pct).join(' → ') || 'No disponible'
      : 'Sin anterior';
    const cell = (row, key) => { const value = valueOf(row, key); return `<td class="mr-cell lvl-${lineLevel(row, value).key}">${pct(value)}</td>`; };
    const line = row => {
      const result = resultOf(row);
      return `<tr><td class="mr-strong">${esc(row.name)}${row.forcedLabel ? `<br><small>${esc(row.forcedLabel)}</small>` : ''}</td><td>${chip(row.lvl)}</td><td class="num mr-strong">${pct(result)}</td>${cell(row, 'units')}${cell(row, 'codes')}${cell(row, 'money')}<td>${esc(earlier(row))}</td></tr>`;
    };
    const missing = c => `<tr><td class="mr-strong">${esc(c.code)} - ${esc(c.name)}</td><td colspan="6">Sin cierre en este corte</td></tr>`;
    const legend = rows.some(row => row.lvl.key === 'forced') ? scaleLegend.replace(/<\/div>$/, `<span><i class="lvl-forced"></i>${FORCED.icon} Cierre forzado: porcentajes reales, sin evaluar como incumplimiento</span></div>`) : scaleLegend;
    // Apart, so a table that continues on the next sheet does not repeat the chart.
    return { chart, table: `<table data-split class="mr-state"><thead><tr><th>Centro</th><th>Nivel</th><th class="num">Resultado</th><th class="mr-center">Unidades</th><th class="mr-center">Códigos</th><th class="mr-center">Valor</th><th>Resultado de inventarios anteriores</th></tr></thead><tbody>${rows.map(line).join('')}${pending.map(missing).join('')}</tbody></table>${legend}` };
  }
  function eruGroups(first, groups) {
    const lossOf = g => sum(CAUSE_KEYS, key => g.eru.causes[key]);
    const max = Math.max(...groups.map(lossOf), 1);
    return `<table data-split><thead><tr><th>${esc(first)}</th><th class="num">Correctos</th><th class="num">%</th><th class="num">Con baja</th><th>Causas</th></tr></thead><tbody>${groups.map(g => `<tr><td class="mr-strong">${esc(g.name)}</td><td class="num">${qty(g.eru.exact)} / ${qty(g.eru.evaluated)}</td><td class="num">${pct(ratio(g.eru.exact, g.eru.evaluated))}</td><td class="num">${qty(lossOf(g))}</td><td class="mr-wide">${stack(g.eru.causes, max, 175)}</td></tr>`).join('')}</tbody></table>`;
  }
  const topTable = (list, helpers, color, total, sign) => {
    const max = Math.max(...list.map(helpers.cost), 1);
    return `<table data-split class="mr-diff"><thead><tr><th>Código</th><th>Alm.</th><th class="num">Sist.</th><th class="num">Físico</th><th class="num">Dif.</th><th>Bs</th><th class="num">% del total</th><th>Motivo</th></tr></thead><tbody>${list.map(item => `<tr><td>${esc(item.sku)}</td><td>${esc(item.almacen)}</td><td class="num">${qty(item.stockSistema)}</td><td class="num">${qty(physical(item, helpers.final))}</td><td class="num">${sign}${qty(Math.abs(helpers.final(item)))}</td><td>${hbar(helpers.cost(item), max, 58, color, decimal(helpers.cost(item)))}</td><td class="num">${pct(total ? helpers.cost(item) / total * 100 : 0)}</td><td>${esc(justifiedPart(item) + justification(item))}</td></tr>`).join('') || '<tr><td colspan="8">Sin registros.</td></tr>'}</tbody></table>`;
  };
  const annexTable = (list, helpers, color, sign, emptyText) => {
    const max = Math.max(...list.map(helpers.cost), 1);
    return `<table data-split><thead><tr><th>Código</th><th>Descripción</th><th>Clase</th><th>Almacén · ubicación</th><th class="num">Sistema</th><th class="num">Físico</th><th class="num">Dif.</th><th>Bs</th><th>Justificación</th></tr></thead><tbody>${list.map(item => `<tr><td>${esc(item.sku)}</td><td>${esc(item.descripcion)}</td><td>${esc(item.abc)}</td><td>${esc(item.almacen)} · ${esc(item.ubicacion)}</td><td class="num">${qty(item.stockSistema)}</td><td class="num">${qty(physical(item, helpers.final))}</td><td class="num">${sign}${qty(Math.abs(helpers.final(item)))}</td><td>${hbar(helpers.cost(item), max, 70, color, decimal(helpers.cost(item)))}</td><td>${esc(justifiedPart(item) + justification(item))}</td></tr>`).join('') || `<tr><td colspan="9">${esc(emptyText)}</td></tr>`}</tbody></table>`;
  };

  // Each role signs on its own line. A role without known names keeps one blank line and its title.
  function signatures(roles) {
    return `<div class="mr-signs${roles.length === 1 ? ' mr-signs-single' : ''}">${roles.map(([role, names]) => `<div class="mr-sign-role"><h4>${esc(role)}</h4><div class="mr-sign-lines">${(names.length ? names : ['']).map(name => `<div class="mr-sign-line"><i></i><span>${name ? esc(name) : '&nbsp;'}</span></div>`).join('')}</div></div>`).join('')}</div>`;
  }

  const unitsOf = amount => `${qty(amount.units)} ${amount.units === 1 ? 'unidad' : 'unidades'}`;
  const linesOf = amount => `${qty(amount.lines)} ${amount.lines === 1 ? 'línea' : 'líneas'}`;
  const differencesText = group => [
    group.shortage.lines ? `faltantes por ${bs(group.shortage.cost)} (${linesOf(group.shortage)}, ${unitsOf(group.shortage)})` : '',
    group.surplus.lines ? `sobrantes por ${bs(group.surplus.cost)} (${linesOf(group.surplus)}, ${unitsOf(group.surplus)})` : ''
  ].filter(Boolean).join(' y ');

  // Closing sheet of both documents. Shortages and surpluses stay apart: none offsets the other.
  function closingSheet({ right, footer, group, overall, helpers, extraActions = [], conclusion, roles }) {
    const i = indicators(group);
    const rows = [
      ['Unidades correctas', 'Unidades conformes frente a las del sistema', i.units, `${qty(group.unitsExact)} de ${qty(group.units)}`],
      ['Códigos correctos', 'Códigos sin diferencia frente a los revisados', i.codes, `${qty(group.skusExact)} de ${qty(group.skus)}`],
      ['Valor correcto', 'Valor sin faltantes ni sobrantes frente al del sistema', i.money, `${bs(i.valueExact)} de ${bs(group.value)}`]
    ];
    const below = limit => rows.filter(row => row[2] < limit).map(row => `<b>${esc(row[0].toLowerCase())}</b> (${pct(row[2])})`).join(', ');
    const standing = {
      perfect: 'Unidades, códigos y valor están al 100%.',
      ok: 'Unidades, códigos y valor están en 98% o más.',
      min: `Unidades, códigos y valor están en 95% o más. Para llegar a Cumplimiento falta alcanzar 98% en ${below(98)}.`,
      no: `No se alcanza el mínimo de 95% en ${below(95)}.`,
      forced: `El cierre se forzó con ${qty(forcedLines(group))} ${forcedLines(group) === 1 ? 'ítem' : 'ítems'} sin justificar, así que no se evalúa como incumplimiento. Bajo 95%: ${below(95)}.`,
      nil: 'No hay datos suficientes para dar un resultado.'
    }[overall.key];
    const eruLoss = group.eru.evaluated - group.eru.exact;
    const concentration = (list, total) => {
      const top = list.slice(0, 3);
      const part = sum(top, helpers.cost);
      return top.length && total > 0 ? ` Empezar por ${top.map(item => esc(item.sku)).join(', ')}, que suman ${Math.round(part / total * 100)}% del monto.` : '';
    };
    const actions = [
      group.shortage.lines && ['Aclarar los faltantes', `Revisar documentos, recontar lo necesario y tramitar el ajuste que corresponda.${concentration(helpers.shortages, group.shortage.cost)}`, `${linesOf(group.shortage)} · ${unitsOf(group.shortage)}`, bs(group.shortage.cost)],
      group.surplus.lines && ['Aclarar los sobrantes', `Revisar ingresos, traspasos y despachos relacionados.${concentration(helpers.surpluses, group.surplus.cost)}`, `${linesOf(group.surplus)} · ${unitsOf(group.surplus)}`, bs(group.surplus.cost)],
      group.damage.lines && ['Separar las averías', 'Identificarlas físicamente y validar garantía o baja autorizada.', `${linesOf(group.damage)} · ${unitsOf(group.damage)}`, bs(group.damage.cost)],
      eruLoss > 0 && ['Ordenar las ubicaciones', 'Unificar códigos en varias ubicaciones y corregir las que faltan o no son válidas.', `${qty(eruLoss)} ${eruLoss === 1 ? 'código' : 'códigos'} por almacén`, '—'],
      ...extraActions
    ].filter(Boolean);
    return sheet('Diagnóstico y recomendación', right, `
      <div class="mr-row mr-c13-wide">
        ${panel('Dónde estamos', `<p class="mr-lead">${chip(overall)}</p><p class="mr-text">${standing}</p><p class="mr-more">Ubicación (ERU): ${pct(i.eru)}. Es un dato aparte y no cambia este resultado.</p>`)}
        ${panel('Indicadores al cierre', `<table><thead><tr><th>Indicador</th><th>Qué mide</th><th class="num">Resultado</th><th class="num">Cantidad</th><th>Nivel</th></tr></thead><tbody>${rows.map(([name, meaning, value, amount]) => `<tr><td class="mr-strong">${name}</td><td>${meaning}</td><td class="num mr-strong">${pct(value)}</td><td class="num">${amount}</td><td>${chip(level(value))}</td></tr>`).join('')}</tbody></table>`)}
      </div>
      ${panel('Qué hacer, en orden', `<table data-split class="mr-actions"><thead><tr><th class="num">#</th><th>Acción</th><th>Cómo</th><th>Alcance</th><th class="num">Monto</th></tr></thead><tbody>${actions.map(([what, how, reach, amount], index) => `<tr><td class="num">${index + 1}</td><td class="mr-strong mr-nowrap">${what}</td><td>${how}</td><td class="mr-nowrap">${reach}</td><td class="num mr-strong">${amount}</td></tr>`).join('') || '<tr><td colspan="5">No quedan diferencias, averías ni bajas de ubicación por atender.</td></tr>'}</tbody></table><p class="mr-more">Asignar responsable y fecha a cada acción, y dejar constancia antes del cierre administrativo.</p>`, 'mr-plain')}
      <div class="mr-row mr-c2">
        ${panel('Regularización contable', `<p class="mr-text">${differencesText(group) ? `Pendiente de regularizar: ${differencesText(group)}. Se tramitan por separado porque ninguno compensa al otro.` : 'No quedan faltantes ni sobrantes por regularizar.'}</p><p class="mr-more">Finanzas y Control de Gestión deben validar y autorizar el ajuste. Este informe no sustituye ese trámite.</p>`)}
        ${panel('Conclusión global', `<p class="mr-text">${conclusion}</p>`)}
      </div>
      ${signatures(roles)}`, footer);
  }

  function renderCenter(inv, metrics, c, { omitPages = [] } = {}) {
    const s = metrics.summary || {};
    const i = indicators(c), overall = result(c);
    const list = (metrics.discrepanciesList || []).filter(item => item && typeof item === 'object');
    const helpers = differences(list);
    const name = c.name || c.center;
    const closedAt = c.lastClosedAt ? new Date(c.lastClosedAt).toLocaleDateString('es-BO', { timeZone: 'America/La_Paz' }) : 'Sin fecha';
    // The center on top and, below it, the name the inventory was created with.
    const created = inv?.inventoryName || inv?.name || inv?.id || 'Inventario';
    const right = `${chip(overall)}`;
    const small = `${esc(name)} · ${esc(created)}`;

    const page1 = sheet(name, `Cierre ${esc(closedAt)} &nbsp; ${right}`, `
      <div class="mr-row mr-c4">
        ${kpi({ label: 'Unidades correctas', value: pct(i.units), status: level(i.units), pair: [i.units1, i.units], line: `${qty(c.unitsExact)} de ${qty(c.units)} unidades`, sub: `Primer conteo: ${qty(c.unitsExact1)} (${pct(i.units1)})` })}
        ${kpi({ label: 'Códigos correctos', value: pct(i.codes), status: level(i.codes), pair: [i.codes1, i.codes], line: `${qty(c.skusExact)} de ${qty(c.skus)} códigos`, sub: `Primer conteo: ${qty(c.skusExact1)} (${pct(i.codes1)})` })}
        ${kpi({ label: 'Valor correcto', value: pct(i.money), status: level(i.money), pair: [i.money1, i.money], line: `${bs(i.valueExact)} de ${bs(c.value)}`, sub: `Primer conteo: ${bs(i.valueExact1)} (${pct(i.money1)})` })}
        ${kpi({ label: 'Ubicación correcta (ERU)', value: pct(i.eru), line: `${qty(c.eru.exact)} de ${qty(c.eru.evaluated)} códigos por almacén`, cls: 'top-info' })}
      </div>
      ${panel('Tiempo para terminar el inventario', durationTable(c.durations || [], false), 'mr-plain')}
      <div class="mr-row mr-c3">
        ${moneyPanel('Faltantes · del primer conteo al cierre', c.firstCount.shortage, c.shortage, 'líneas', c.value, RED)}
        ${moneyPanel('Sobrantes · del primer conteo al cierre', c.firstCount.surplus, c.surplus, 'líneas', c.value, BLUE)}
        ${panel('Averías · se informan aparte', `${shareBar(c.byWarehouse.map((g, index) => ({ label: g.name, desc: `${qty(g.damage.lines)} lín. · ${qty(g.damage.units)} unid.`, value: g.damage.cost, color: PALETTE[index % PALETTE.length], text: decimal(g.damage.cost) })), { empty: 'Sin averías.' })}<div class="mr-figure"><b>${bs(c.damage.cost)}</b><span>${qty(c.damage.lines)} líneas · ${qty(c.damage.units)} unidades</span></div>`)}
      </div>
      <div class="mr-row mr-c2">
        ${panel('Unidades correctas en los últimos inventarios de este centro', historyTable(c, inv))}
        ${panel(`Qué pasó con las ${qty(c.flow.firstDifferences)} diferencias del primer conteo`, flowTable(c))}
      </div>
      <div class="mr-row mr-c2">
        ${panel('Faltantes por código · peso en Bs', shareBar(codeBlocks(helpers.shortages, helpers.cost, c.shortage.cost), { empty: 'Sin faltantes en este inventario.' }))}
        ${panel('Sobrantes por código · peso en Bs', shareBar(codeBlocks(helpers.surpluses, helpers.cost, c.surplus.cost), { empty: 'Sin sobrantes en este inventario.' }))}
      </div>`, 'Medidores: rojo bajo 95%, amarillo de 95% a menos de 98%, verde 98% o más; la aguja es el cierre y la marca exterior, el primer conteo. Para alcanzar un nivel, unidades, códigos y valor deben cumplirlo los tres. ' + DURATION_NOTE, 'Resumen del centro', created);

    const page2 = sheet('Dónde está el problema', small, `
      ${panel('Por almacén', breakdownTable('Almacén', c.byWarehouse, c), 'mr-plain')}
      ${panel('Del inicio según sistema al cierre · por almacén', movementTable('Almacén', c.byWarehouse, c), 'mr-plain')}
      ${panel('Por clase ABC', breakdownTable('Clase', c.byClass, c), 'mr-plain')}
      <div class="mr-row mr-c2">
        ${panel('Faltantes (Bs) por almacén y clase', heat(c.crossWarehouse, 'shortage', 'red', 'Almacén'))}
        ${panel('Sobrantes (Bs) por almacén y clase', heat(c.crossWarehouse, 'surplus', 'blue', 'Almacén'))}
      </div>`, 'Faltantes y sobrantes se muestran por separado; ninguno compensa al otro. Las líneas son registros de conteo. ' + MOVEMENT_NOTE);

    const page3 = sheet('Ubicación (ERU) y causas de la baja', small, `
      <div class="mr-row mr-c13">
        ${kpi({ label: 'Ubicación correcta (ERU)', value: pct(i.eru), line: `${qty(c.eru.exact)} de ${qty(c.eru.evaluated)} códigos por almacén`, cls: 'top-info' })}
        ${panel('Causas de la baja', causeTable(c.eru))}
      </div>
      <div class="mr-row mr-c2">
        ${panel('Por almacén', `${eruGroups('Almacén', c.byWarehouse)}${causeLegend}`)}
        ${panel('Por clase ABC', eruGroups('Clase', c.byClass))}
      </div>
      ${panel('Códigos con mayor valor entre los que tienen baja · lista completa en el Anexo E', issueTable(c.issues.slice(0, 5)), 'mr-plain')}`, 'Cada almacén se evalúa por separado y cada código por almacén entra en una sola causa. Las causas describen el dato registrado.');

    const plan = [
      ['Regularizar faltantes principales', helpers.shortages.slice(0, 5), helpers.cost, ''],
      ['Revisar documentos de otros faltantes', helpers.shortages.slice(5), helpers.cost, ''],
      ['Revisar ingresos y traspasos de sobrantes', helpers.surpluses, helpers.cost, BLUE],
      ['Separar averías y validar garantía o baja', helpers.damaged, item => num(item.costoMalEstadoFinal), AMBER]
    ].filter(row => row[1].length);
    const planMax = Math.max(...plan.map(row => sum(row[1], row[2])), 1);
    const locationRows = [['Unificar códigos en varias ubicaciones', c.eru.causes.multiple], ['Corregir ubicaciones no válidas o faltantes', c.eru.causes.format + c.eru.causes.none + c.eru.causes.additional]].filter(row => row[1] > 0);
    const managers = metrics.reportSignatories?.centerManagers || [];
    const counters = metrics.reportSignatories?.counters || [];
    const page4 = sheet('Principales diferencias y plan de acción', small, `
      ${panel(`Principales faltantes · ${Math.min(6, helpers.shortages.length)} de ${helpers.shortages.length} líneas`, topTable(helpers.shortages.slice(0, 6), helpers, RED, c.shortage.cost, '−'), 'mr-plain')}
      ${panel(`Principales sobrantes · ${Math.min(6, helpers.surpluses.length)} de ${helpers.surpluses.length} líneas`, topTable(helpers.surpluses.slice(0, 6), helpers, BLUE, c.surplus.cost, '+'), 'mr-plain')}
      ${panel('Plan de acción', `<table><thead><tr><th>Acción</th><th class="num">Líneas / códigos</th><th>Monto</th><th>Responsable</th><th>Fecha</th></tr></thead><tbody>${plan.map(([label, rows, cost, color]) => `<tr><td>${esc(label)}</td><td class="num">${qty(rows.length)}</td><td>${hbar(sum(rows, cost), planMax, 170, color || RED, bs(sum(rows, cost)))}</td><td class="mr-blank"></td><td class="mr-blank-s"></td></tr>`).join('')}${locationRows.map(([label, count]) => `<tr><td>${esc(label)}</td><td class="num">${qty(count)}</td><td>—</td><td class="mr-blank"></td><td class="mr-blank-s"></td></tr>`).join('')}${plan.length || locationRows.length ? '' : '<tr><td colspan="5">Sin acciones pendientes.</td></tr>'}</tbody></table>`, 'mr-plain')}
      `, 'Este documento no reemplaza la autorización formal de un ajuste contable.');

    const annexes = [
      sheet(`Anexo A · Faltantes`, `${qty(c.shortage.lines)} líneas · ${qty(c.shortage.units)} unidades · ${bs(c.shortage.cost)}`, annexTable(helpers.shortages, helpers, RED, '−', 'Sin faltantes.'), small),
      sheet(`Anexo B · Sobrantes`, `${qty(c.surplus.lines)} líneas · ${qty(c.surplus.units)} unidades · ${bs(c.surplus.cost)}`, annexTable(helpers.surpluses, helpers, BLUE, '+', 'Sin sobrantes.'), small),
      sheet(`Anexo C · Averías`, `${qty(c.damage.lines)} líneas · ${qty(c.damage.units)} unidades · ${bs(c.damage.cost)}`, `<table data-split><thead><tr><th>Código</th><th>Descripción</th><th>Clase</th><th>Almacén · ubicación</th><th class="num">Unidades</th><th>Valor Bs</th><th>Acción</th></tr></thead><tbody>${helpers.damaged.map(item => `<tr><td>${esc(item.sku)}</td><td>${esc(item.descripcion)}</td><td>${esc(item.abc)}</td><td>${esc(item.almacen)} · ${esc(item.ubicacion)}</td><td class="num">${qty(item.malEstadoFinal ?? item.malEstado)}</td><td>${hbar(num(item.costoMalEstadoFinal), Math.max(...helpers.damaged.map(d => num(d.costoMalEstadoFinal)), 1), 80, AMBER, decimal(item.costoMalEstadoFinal))}</td><td>Validar garantía o baja</td></tr>`).join('') || '<tr><td colspan="7">Sin averías.</td></tr>'}</tbody></table>`, small),
      sheet(`Anexo D · Códigos en varias ubicaciones`, `${qty((metrics.multiLocationSkus || []).filter(sku => sku.severalInWarehouse).length)} códigos en un mismo almacén`, multiLocationTable((metrics.multiLocationSkus || []).filter(sku => sku.severalInWarehouse)), small),
      sheet(`Anexo E · Códigos con baja de ubicación`, `${qty(c.issues.length)} códigos`, issueTable(c.issues), small),
      sheet('Anexo F · Cálculo y responsables', 'Referencia', `<table class="mr-defs"><tbody>
        <tr><th>Unidades correctas<small>ERI de cantidad</small></th><td>Unidades conformes ÷ unidades del sistema.</td></tr>
        <tr><th>Códigos correctos<small>ERI de SKU</small></th><td>Códigos sin diferencia ÷ códigos revisados.</td></tr>
        <tr><th>Valor correcto<small>ERI monetario</small></th><td>Valor de cada línea sin su diferencia, sin bajar de cero, ÷ valor del sistema. Un sobrante no compensa un faltante.</td></tr>
        <tr><th>Ubicación correcta<small>ERU</small></th><td>Cada almacén se evalúa por separado: códigos con una sola ubicación en ese almacén, que es la principal y tiene 10 caracteres ÷ códigos evaluados por almacén. No cuenta para el resultado.</td></tr>
        <tr><th>Escala NIBOL Multimarcas</th><td>100%: perfecto cumplimiento · 98% o más: cumplimiento · 95% a menos de 98%: mínimo de cumplimiento · menos de 95%: no cumple.</td></tr>
        <tr><th>Resultado del informe</th><td>Para alcanzar un nivel, unidades, códigos y valor deben cumplirlo los tres.</td></tr>
        <tr><th>Responsables de conteo</th><td>${counters.map(esc).join(', ') || 'No registrados'}</td></tr>
        <tr><th>Inventarios incluidos</th><td>${c.inventories.map(esc).join(', ')}</td></tr>
        <tr><th>Alcance</th><td>${qty(s.totalItemsAudited)} líneas revisadas.</td></tr>
      </tbody></table>${scaleLegend}`, small)
    ];
    const differing = c.shortage.lines + c.surplus.lines;
    const conclusion = `El inventario de ${esc(name)} revisó ${qty(s.totalItemsAudited)} líneas y ${qty(c.units)} unidades del sistema, con resultado <b>${esc(overall.label.toLowerCase())}</b>. Al cierre, la exactitud es ${pct(i.units)} en unidades, ${pct(i.codes)} en códigos y ${pct(i.money)} en valor; la ubicación es ${pct(i.eru)}. ${differing ? `Quedan ${qty(differing)} ${differing === 1 ? 'línea' : 'líneas'} con diferencia: ${differencesText(c)}.` : 'No quedan líneas con diferencia.'}${c.damage.lines ? ` Las averías suman ${bs(c.damage.cost)} (${linesOf(c.damage)}).` : ''} Corresponde dar seguimiento a lo pendiente, conservar la evidencia y obtener las autorizaciones de ajuste antes del cierre administrativo.`;
    const closing = closingSheet({ right: small, footer: 'Este documento no reemplaza la autorización formal de un ajuste contable.', group: c, overall, helpers, conclusion,
      roles: [['Responsable de conteo', counters], ['Responsable de almacén', managers], ['Responsable de Inventarios', ['Humberto Alonso Rios Lino']]] });
    return [page1, page2, page3, page4, ...annexes, closing].filter((_, index) => !omitPages.includes(index)).join('');
  }

  function historyTable(c, inv) {
    const history = c.history || [];
    if (!history.length) return '<p class="mr-more">Sin inventarios cerrados en los datos cargados.</p>';
    const valueOf = closure => ratio(closure.exactUnits, closure.totalUnits) ?? num(closure.eri);
    const dateOf = closure => new Date(closure.date).toLocaleDateString('es-BO', { timeZone: 'America/La_Paz' });
    const rows = history.map((closure, index) => {
      const last = index === history.length - 1;
      return `<tr class="${last ? 'mr-strong' : ''}"><td>${esc(closure.name || closure.id)}</td><td>${esc(dateOf(closure))}</td><td class="num">${qty(closure.exactUnits)}</td><td class="num">${qty(closure.totalUnits)}</td><td class="num">${pct(valueOf(closure))}</td></tr>`;
    }).join('');
    // The same line chart as the monthly report, one point per closure, with the 95% and 98% marks.
    const shortDate = closure => new Date(closure.date).toLocaleDateString('es-BO', { timeZone: 'America/La_Paz', day: '2-digit', month: '2-digit' });
    const chart = history.length > 1 ? lineChart({ categories: history.map(shortDate), width: 500, height: 150,
      series: [{ key: 'history', label: 'Unidades correctas', color: BLUE, labels: true, marks: true, width: 2.5, values: history.map(valueOf),
        tips: history.map(closure => `${closure.name || closure.id} · ${pct(valueOf(closure))}`) }] }) : '';
    const note = history.length === 1 ? '<p class="mr-more">Este centro no tiene un inventario anterior con el que comparar.</p>' : '';
    return `${chart}<table class="mr-history"><thead><tr><th>Inventario</th><th>Cierre</th><th class="num">Correctas</th><th class="num">De</th><th class="num">Porcentaje</th></tr></thead><tbody>${rows}</tbody></table>${note}`;
  }
  function flowTable(c) {
    const f = c.flow, total = f.firstDifferences;
    return shareBar([
      { label: 'Resueltas', desc: 'en reconteo', value: f.resolved, color: GRAY, text: qty(f.resolved) },
      { label: 'Siguen en faltante', value: f.stillShort, color: RED, text: qty(f.stillShort) },
      { label: 'Siguen en sobrante', value: f.stillSurplus, color: BLUE, text: qty(f.stillSurplus) }
    ], { note: `Primer conteo: ${qty(total)} líneas · ${qty(c.firstCount.shortage.lines)} faltantes y ${qty(c.firstCount.surplus.lines)} sobrantes${f.appeared ? `. Además, ${qty(f.appeared)} líneas sin diferencia en el primer conteo la tuvieron al cierre.` : '.'}`, empty: 'Sin diferencias en el primer conteo.' });
  }
  // The five heaviest codes, each with its color, and the rest together in gray.
  const codeBlocks = (list, cost, total) => {
    const top = list.slice(0, 5).map((item, index) => ({ label: item.sku, desc: String(item.descripcion || '').slice(0, 34), value: cost(item), color: PALETTE[index] }));
    const rest = Math.max(0, num(total) - sum(top, item => item.value));
    if (rest > 0.005 && list.length > 5) top.push({ label: `${qty(list.length - 5)} líneas más`, value: rest, color: REST });
    return top;
  };
  function issueTable(issues) {
    const swatch = cause => `<i class="mr-swatch" style="background:${CAUSES[cause]?.color}"></i>`;
    return `<table data-split><thead><tr><th>Código</th><th>Descripción</th><th>Clase</th><th>Almacén</th><th>Ubicación principal</th><th>Otras ubicaciones</th><th>Causa</th><th class="num">Unid. sistema</th><th class="num">Valor Bs</th></tr></thead><tbody>${issues.map(item => `<tr><td>${esc(item.sku)}</td><td>${esc(item.descripcion)}</td><td>${esc(item.abc)}</td><td>${esc(item.warehouse)}</td><td>${esc(item.primary || 'Sin registrar')}</td><td>${esc(item.others.join(' · ') || '—')}</td><td>${swatch(item.cause)}${esc(CAUSES[item.cause]?.label)}</td><td class="num">${qty(item.units)}</td><td class="num">${decimal(item.value)}</td></tr>`).join('') || '<tr><td colspan="9">Sin códigos con baja.</td></tr>'}</tbody></table>`;
  }
  function multiLocationTable(list) {
    const rows = list.flatMap(sku => (sku.locations || []).map(location => `<tr><td>${esc(sku.sku)}</td><td>${esc(sku.descripcion)}</td><td>${esc(location.almacen)}</td><td>${esc(location.ubicacion)}${location.isAdditionalLocation ? ' (adicional)' : ''}</td><td class="num">${qty(location.stockSistema)}</td><td class="num">${qty(location.diffFinal ?? location.diferencia)}</td></tr>`)).join('');
    return `<table data-split><thead><tr><th>Código</th><th>Descripción</th><th>Almacén</th><th>Ubicación</th><th class="num">Sistema</th><th class="num">Dif. final</th></tr></thead><tbody>${rows || '<tr><td colspan="6">Sin códigos en varias ubicaciones.</td></tr>'}</tbody></table>`;
  }

  function renderConsolidated(inv, metrics, data, { omitPages = [] } = {}) {
    const centers = data.centers.map(c => ({ ...c, i: indicators(c), lvl: result(c) }));
    const pending = data.pendingCenters || [];
    const total = {
      units: sum(centers, c => c.units), unitsExact: sum(centers, c => c.unitsExact), unitsExact1: sum(centers, c => c.unitsExact1),
      skus: sum(centers, c => c.skus), skusExact: sum(centers, c => c.skusExact), skusExact1: sum(centers, c => c.skusExact1),
      value: sum(centers, c => c.value), valueExact: sum(centers, c => c.valueExact ?? indicators(c).valueExact), valueExact1: sum(centers, c => c.valueExact1 ?? indicators(c).valueExact1),
      shortage: { lines: sum(centers, c => c.shortage.lines), units: sum(centers, c => c.shortage.units), cost: sum(centers, c => c.shortage.cost) },
      surplus: { lines: sum(centers, c => c.surplus.lines), units: sum(centers, c => c.surplus.units), cost: sum(centers, c => c.surplus.cost) },
      damage: { lines: sum(centers, c => c.damage.lines), units: sum(centers, c => c.damage.units), cost: sum(centers, c => c.damage.cost) },
      firstCount: { shortage: { cost: sum(centers, c => c.firstCount.shortage.cost) }, surplus: { cost: sum(centers, c => c.firstCount.surplus.cost) } },
      eru: { evaluated: sum(centers, c => c.eru.evaluated), exact: sum(centers, c => c.eru.exact), causes: Object.fromEntries(CAUSE_KEYS.map(key => [key, sum(centers, c => c.eru.causes[key])])) }
    };
    const i = indicators(total);
    const count = key => centers.filter(c => c.lvl.key === key).length;
    const stateLines = c => [
      { key: 'units', label: 'Cant.', value: c.i.units, amount: `${qty(c.unitsExact)} de ${qty(c.units)}`, first: c.i.units1 },
      { key: 'codes', label: 'Línea', value: c.i.codes, amount: `${qty(c.skusExact)} de ${qty(c.skus)}`, first: c.i.codes1 },
      { key: 'money', label: 'Valor', value: c.i.money, amount: `Bs ${decimal(c.i.valueExact)} de ${decimal(c.value)}`, first: c.i.money1 }
    ];
    const lowest = c => Math.min(num(c.i.units), num(c.i.codes), num(c.i.money));
    const byWorst = centers.slice().sort((a, b) => lowest(a) - lowest(b));
    const met = count('perfect') + count('ok') + count('min');
    const known = centers.length + pending.length;
    const levelsLine = `${count('perfect')} perfecto · ${count('ok')} cumplimiento · ${count('min')} mínimo · ${count('no')} no cumple${count('forced') ? ` · ${count('forced')} cierre forzado` : ''}${pending.length ? ` · ${pending.length} sin cierre` : ''}`;
    const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const [reportYear, reportMonth] = String(metrics.filters?.month || '').split('-');
    const period = reportMonth ? `Inventarios creados en ${monthNames[Number(reportMonth) - 1]} ${esc(reportYear)}` : metrics.filters?.startDate || metrics.filters?.endDate ? `${esc(metrics.filters.startDate || 'Inicio')} a ${esc(metrics.filters.endDate || 'Actualidad')}` : esc(inv?.name || 'Todo el histórico');

    const state = statusChart(byWorst.map(c => ({ code: c.center, name: c.name, lvl: c.lvl, lines: stateLines(c), earlier: earlierClosures(c), forcedLabel: (c.durations || []).map(row => row.forcedLabel).filter(Boolean).join(' · ') })), pending);
    const page1 = sheet(`Consolidado nacional · ${known} centros`, period, `
      <div class="mr-row mr-c4">
        ${kpi({ label: 'Centros que alcanzan al menos el mínimo', value: `${met} de ${known}`, line: levelsLine })}
        ${kpi({ label: 'Unidades correctas', value: pct(i.units), status: level(i.units), pair: [i.units1, i.units], line: `${qty(total.unitsExact)} de ${qty(total.units)} unidades`, sub: `Primer conteo: ${qty(total.unitsExact1)} (${pct(i.units1)})` })}
        ${kpi({ label: 'Códigos correctos', value: pct(i.codes), status: level(i.codes), pair: [i.codes1, i.codes], line: `${qty(total.skusExact)} de ${qty(total.skus)} códigos`, sub: `Primer conteo: ${qty(total.skusExact1)} (${pct(i.codes1)})` })}
        ${kpi({ label: 'Valor correcto', value: pct(i.money), status: level(i.money), pair: [i.money1, i.money], line: `${bs(i.valueExact)} de ${bs(total.value)}`, sub: `Primer conteo: ${pct(i.money1)}` })}
      </div>
      <div class="mr-row mr-c4">
        ${kpi({ label: 'Faltantes', value: bs(total.shortage.cost), line: `${qty(total.shortage.lines)} líneas · ${qty(total.shortage.units)} unidades`, cls: 'top-short' })}
        ${kpi({ label: 'Sobrantes', value: bs(total.surplus.cost), line: `${qty(total.surplus.lines)} líneas · ${qty(total.surplus.units)} unidades`, cls: 'top-surplus' })}
        ${kpi({ label: 'Averías', value: bs(total.damage.cost), line: `${qty(total.damage.lines)} líneas · ${qty(total.damage.units)} unidades`, cls: 'top-damage' })}
        ${kpi({ label: 'Ubicación correcta (ERU)', value: pct(i.eru), line: `${qty(total.eru.exact)} de ${qty(total.eru.evaluated)} códigos por almacén`, cls: 'top-info' })}
      </div>
      ${panel(`Estado por centro · ${levelsLine}`, state.chart, 'mr-interactive')}${panel('Cada centro', state.table, 'mr-plain')}`, 'Totales calculados sumando las bases de cada centro. Medidores: rojo bajo 95%, amarillo de 95% a menos de 98%, verde 98% o más; la aguja es el cierre y la marca exterior, el primer conteo.', 'Resumen consolidado');

    const kMoney = value => value >= 1e6 ? `${(value / 1e6).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} M` : decimal(value);
    const cell = (value, quantity) => `<td class="mr-cell lvl-${level(value).key}">${pct(value)}<small>${quantity}</small></td>`;
    const previous = c => {
      const history = c.history || [];
      const prior = history.slice(0, -1).reverse().find(closure => closure.type === history[history.length - 1].type);
      if (!prior) return '<span class="mr-more">Sin inventario anterior</span>';
      const before = ratio(prior.exactUnits, prior.totalUnits) ?? num(prior.eri), now = c.i.units, delta = now - before;
      return `${pct(before)} → ${pct(now)}<br><span class="mr-more">${delta >= 0 ? '+' : '−'}${Math.abs(delta).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} puntos</span>`;
    };
    const money2 = (label, a) => `${bs(a.cost)}<br><span class="mr-more">${qty(a.lines)} lín. · ${qty(a.units)} u.</span>`;
    const page2 = sheet('Comparación entre centros', 'Peor resultado primero', `<table class="mr-score" data-split><thead><tr><th>Centro</th><th>Resultado</th><th class="mr-center">Unidades</th><th class="mr-center">Códigos</th><th class="mr-center">Valor (Bs)</th><th class="mr-center">Ubicación</th><th class="num">Faltantes</th><th class="num">Sobrantes</th><th class="num">Averías</th><th class="num">Unidades: inventario anterior → este</th></tr></thead><tbody>${byWorst.map(c => `<tr><td class="mr-strong">${esc(c.name)}</td><td>${chip(c.lvl)}</td>${cell(c.i.units, `${qty(c.unitsExact)}/${qty(c.units)}`)}${cell(c.i.codes, `${qty(c.skusExact)}/${qty(c.skus)}`)}${cell(c.i.money, `${kMoney(c.i.valueExact)}/${kMoney(c.value)}`)}${cell(c.i.eru, `${qty(c.eru.exact)}/${qty(c.eru.evaluated)}`)}<td class="num">${money2('', c.shortage)}</td><td class="num">${money2('', c.surplus)}</td><td class="num">${money2('', c.damage)}</td><td class="num">${previous(c)}</td></tr>`).join('')}${pending.map(c => `<tr><td class="mr-strong">${esc(c.code)} - ${esc(c.name)}</td><td>${chip({ key: 'nil', icon: '–', label: 'Sin cierre' })}</td><td colspan="4" class="mr-center mr-more">Sin cierre en este corte</td><td class="num">–</td><td class="num">–</td><td class="num">–</td><td class="num">–</td></tr>`).join('')}</tbody><tfoot><tr><td>Consolidado (${centers.length} centros)</td><td>${chip(worst([i.units, i.codes, i.money]))}</td>${[[i.units, `${qty(total.unitsExact)}/${qty(total.units)}`], [i.codes, `${qty(total.skusExact)}/${qty(total.skus)}`], [i.money, `${kMoney(i.valueExact)}/${kMoney(total.value)}`], [i.eru, `${qty(total.eru.exact)}/${qty(total.eru.evaluated)}`]].map(([value, quantity]) => `<td class="mr-center">${pct(value)}<br><span class="mr-more">${quantity}</span></td>`).join('')}<td class="num">${bs(total.shortage.cost)}</td><td class="num">${bs(total.surplus.cost)}</td><td class="num">${bs(total.damage.cost)}</td><td></td></tr></tfoot></table>${scaleLegend}`, 'Ubicación se informa y no cuenta para el resultado. Última columna: unidades correctas del inventario anterior del centro y de este.');

    const ranked = (side, color, noun) => {
      const rows = centers.slice().sort((a, b) => b[side].cost - a[side].cost);
      const leaders = rows.slice(0, 3).filter(c => c[side].cost > 0);
      const top = sum(leaders, c => c[side].cost), all = total[side].cost;
      return panel(`${noun}: ${bs(all)}${all ? ` · ${leaders.length} ${leaders.length === 1 ? 'centro concentra' : 'centros concentran'} ${Math.round(top / all * 100)}%` : ''}`, `<table data-split><thead><tr><th>Centro</th><th>Bs</th><th class="num">Líneas</th><th class="num">Unid.</th><th class="num">% del total</th></tr></thead><tbody>${rows.map((c, index) => `<tr><td class="${index < leaders.length ? 'mr-strong' : ''}">${esc(c.center)}</td><td>${hbar(c[side].cost, Math.max(rows[0][side].cost, 1), 190, index < leaders.length ? color : GRAY, decimal(c[side].cost))}</td><td class="num">${qty(c[side].lines)}</td><td class="num">${qty(c[side].units)}</td><td class="num">${pct(all ? c[side].cost / all * 100 : 0)}</td></tr>`).join('')}</tbody></table>`);
    };
    const classRows = side => centers.slice().sort((a, b) => b[side].cost - a[side].cost).slice(0, 5).map(c => ({ name: c.name, cells: Object.fromEntries(c.byClass.map(g => [g.name, { [side]: g[side].cost }])) }));
    const page3 = sheet('Faltantes y sobrantes por centro', 'Se muestran por separado', `
      <div class="mr-row mr-c2">${ranked('shortage', RED, 'Faltantes')}${ranked('surplus', BLUE, 'Sobrantes')}</div>
      <div class="mr-row mr-c2">
        ${panel('Faltantes (Bs) por clase · 5 centros con más faltante', heat(classRows('shortage'), 'shortage', 'red', 'Centro'))}
        ${panel('Sobrantes (Bs) por clase · 5 centros con más sobrante', heat(classRows('surplus'), 'surplus', 'blue', 'Centro'))}
      </div>`, 'Las líneas son registros de conteo. Ningún monto compensa a otro.');

    const helpers = differences((metrics.discrepanciesList || []).filter(item => item && typeof item === 'object'));
    const globalTable = (rows, color, sign, all) => `<table data-split class="mr-diff"><thead><tr><th>Centro</th><th>Código</th><th>Clase</th><th class="num">Unid.</th><th>Bs</th><th class="num">% del total</th><th>Motivo</th></tr></thead><tbody>${rows.map(item => `<tr><td>${esc(item.center)}</td><td>${esc(item.sku)}</td><td>${esc(item.abc)}</td><td class="num">${sign}${qty(Math.abs(helpers.final(item)))}</td><td>${hbar(helpers.cost(item), Math.max(helpers.cost(rows[0]), 1), 90, color, decimal(helpers.cost(item)))}</td><td class="num">${all ? pct(helpers.cost(item) / all * 100) : '—'}</td><td>${esc(justification(item))}</td></tr>`).join('') || '<tr><td colspan="7">Sin registros.</td></tr>'}</tbody></table>`;
    const damageRows = centers.slice().sort((a, b) => b.damage.cost - a.damage.cost);
    const page4 = sheet('Mayores diferencias', period, `
      ${panel('Mayores faltantes de todos los centros', globalTable(helpers.shortages.slice(0, 8), RED, '−', total.shortage.cost), 'mr-plain')}
      ${panel('Mayores sobrantes de todos los centros', globalTable(helpers.surpluses.slice(0, 8), BLUE, '+', total.surplus.cost), 'mr-plain')}`, 'Faltantes y sobrantes se muestran por separado; ninguno compensa al otro.');
    const page5 = sheet('Averías y cobertura', period, `
      <div class="mr-row mr-c2">
        ${panel(`Averías por centro · ${bs(total.damage.cost)} · ${qty(total.damage.lines)} líneas`, shareBar([
          ...damageRows.slice(0, 5).map((c, index) => ({ label: c.name, desc: `${qty(c.damage.lines)} lín.`, value: c.damage.cost, color: PALETTE[index], text: decimal(c.damage.cost) })),
          { label: `${qty(Math.max(0, damageRows.length - 5))} centros más`, value: sum(damageRows.slice(5), c => c.damage.cost), color: REST, text: decimal(sum(damageRows.slice(5), c => c.damage.cost)) }
        ], { empty: 'Sin averías.' }))}
        ${panel('Cobertura del corte', `<table class="mr-flat"><tbody><tr><td>Centros con cierre</td><td class="num mr-strong">${centers.length} de ${known}</td></tr><tr><td>Sin cierre</td><td class="num mr-strong mr-wrap">${pending.map(c => `${esc(c.code)} ${esc(c.name)}`).join(', ') || 'Ninguno'}</td></tr><tr><td>Inventarios incluidos</td><td class="num mr-strong">${qty(sum(centers, c => c.inventories.length))}</td></tr><tr><td>Centros con más de un inventario</td><td class="num mr-strong mr-wrap">${centers.filter(c => c.inventories.length > 1).map(c => `${esc(c.center)} (${c.inventories.length})`).join(', ') || 'Ninguno'}</td></tr><tr><td>Códigos revisados</td><td class="num mr-strong">${qty(total.skus)}</td></tr><tr><td>Inicio según sistema</td><td class="num mr-strong">${qty(total.units)} unid. · ${bs(total.value)}</td></tr><tr><td>Faltantes al cierre</td><td class="num mr-strong">${qty(total.shortage.units)} unid. · ${bs(total.shortage.cost)}</td></tr><tr><td>Sobrantes al cierre</td><td class="num mr-strong">${qty(total.surplus.units)} unid. · ${bs(total.surplus.cost)}</td></tr><tr><td>Cierre</td><td class="num mr-strong">${qty(closingUnits(total))} unid. · ${bs(closingValue(total))}</td></tr></tbody></table>`)}
      </div>
      ${panel('Del inicio según sistema al cierre · por centro', movementTable('Centro', centers, total), 'mr-plain')}`, MOVEMENT_NOTE);
    const eruRows = centers.slice().sort((a, b) => num(a.i.eru) - num(b.i.eru));
    const lossOf = c => sum(CAUSE_KEYS, key => c.eru.causes[key]);
    const maxLoss = Math.max(...eruRows.map(lossOf), 1);
    const page6 = sheet('Ubicación (ERU) y causas de la baja', 'Todos los centros', `
      <div class="mr-row mr-c13">
        ${kpi({ label: 'Ubicación correcta (ERU)', value: pct(i.eru), line: `${qty(total.eru.exact)} de ${qty(total.eru.evaluated)} códigos por almacén`, cls: 'top-info' })}
        ${panel('Causas de la baja · todos los centros', causeTable(total.eru))}
      </div>
      ${panel('Por centro · peor ubicación primero', `<table data-split><thead><tr><th>Centro</th><th class="num">Correctos</th><th class="num">%</th><th class="num">Con baja</th><th>Causas</th>${CAUSE_KEYS.map(key => `<th class="num">${esc({ multiple: 'Varias ubic.', format: 'Formato', none: 'Sin ubic.', additional: 'Solo adic.' }[key])}</th>`).join('')}</tr></thead><tbody>${eruRows.map(c => `<tr><td class="mr-strong">${esc(c.name)}</td><td class="num">${qty(c.eru.exact)} / ${qty(c.eru.evaluated)}</td><td class="num">${pct(c.i.eru)}</td><td class="num">${qty(lossOf(c))}</td><td class="mr-wide">${stack(c.eru.causes, maxLoss, 230)}</td>${CAUSE_KEYS.map(key => `<td class="num">${qty(c.eru.causes[key])}</td>`).join('')}</tr>`).join('')}</tbody></table>${causeLegend}`, 'mr-plain')}`, 'Cada almacén se evalúa por separado y cada código por almacén entra en una sola causa. La lista está en el informe de cada centro.');
    const overall = worst([i.units, i.codes, i.money]);
    const belowMinimum = centers.filter(c => c.lvl.key === 'no').map(c => esc(c.name));
    const differing = total.shortage.lines + total.surplus.lines;
    const scope = period ? ` (${period})` : '';
    const conclusion = `El consolidado de ${known} centros${scope} revisó ${qty(metrics.summary?.totalItemsAudited ?? total.skus)} líneas y ${qty(total.units)} unidades del sistema, con resultado <b>${esc(overall.label.toLowerCase())}</b>. ${met} de ${known} centros alcanzan al menos el mínimo${pending.length ? ` y ${pending.length} no ${pending.length === 1 ? 'tiene' : 'tienen'} cierre en este corte` : ''}. Al cierre, la exactitud es ${pct(i.units)} en unidades, ${pct(i.codes)} en códigos y ${pct(i.money)} en valor; la ubicación es ${pct(i.eru)}. ${differing ? `Quedan ${qty(differing)} ${differing === 1 ? 'línea' : 'líneas'} con diferencia: ${differencesText(total)}.` : 'No quedan líneas con diferencia.'}${total.damage.lines ? ` Las averías suman ${bs(total.damage.cost)} (${linesOf(total.damage)}).` : ''} Corresponde dar seguimiento a lo pendiente, conservar la evidencia y obtener las autorizaciones de ajuste antes del cierre administrativo.`;
    const closing = closingSheet({ right: period, footer: 'Este documento no reemplaza la autorización formal de un ajuste contable. Cada centro firma además su propio informe.', group: total, overall, helpers, conclusion,
      extraActions: [
        belowMinimum.length && ['Atender los centros que no cumplen', `Priorizar el seguimiento en ${belowMinimum.join(', ')}.`, `${belowMinimum.length} ${belowMinimum.length === 1 ? 'centro' : 'centros'}`, '—'],
        pending.length && ['Completar los cierres pendientes', `Falta el cierre de ${pending.map(c => `${esc(c.code)} ${esc(c.name)}`).join(', ')}.`, `${pending.length} ${pending.length === 1 ? 'centro' : 'centros'}`, '—']
      ],
      roles: [['Responsable de Control de Inventarios', ['Humberto Alonso Rios Lino']]] });
    const durations = centers.flatMap(c => c.durations || []);
    const pageTime = sheet('Tiempo para terminar cada inventario', period,
      panel(`${qty(durations.filter(row => row.finished && row.sameDay).length)} en un solo día · ${qty(durations.filter(row => row.finished && row.available && !row.sameDay).length)} en más de un día`, durationTable(durations, true), 'mr-plain'), DURATION_NOTE);
    return [page1, page2, page3, page4, page5, page6, pageTime, closing].filter((_, index) => !omitPages.includes(index)).join('');
  }

  // ===== Monthly report: how the selected inventories of one month advanced, in general and by center. =====
  const MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const monthLabel = key => { const [year, month] = String(key).split('-'); return `${MONTH_NAMES[Number(month) - 1] || ''} ${year || ''}`.trim(); };
  const dayLabel = day => {
    const parts = String(day || '').split('-');
    return parts.length >= 3 && parts[1] && parts[2] ? `${parts[2]}/${parts[1]}` : '—';
  };
  // Some legacy closures only have the units indicator. Use every valid
  // indicator available rather than blanking the whole result when one is absent.
  const lowestOf = i => {
    if (!i) return null;
    const source = Array.isArray(i) ? i : [i.units, i.codes, i.money];
    const available = source.filter(value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))).map(Number);
    return available.length ? Math.min(...available) : null;
  };
  const share = value => `${num(value).toLocaleString('es-BO', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
  const byCode = (a, b) => String(a.code).localeCompare(String(b.code), 'es', { numeric: true });
  const CLASS_COLORS = { A: '#2a7de1', B: '#f07030', C: '#0aa889' };
  const OTHER_COLORS = ['#d89c00', '#e0559a', '#9aa3ae', '#7b5cd6'];
  const className = name => name === 'Sin almacén' || !String(name || '').trim() ? 'Sin clase' : String(name).trim();
  const interactiveNote = '<p class="mr-hint" data-html2canvas-ignore="true">Pase el cursor sobre un punto para ver el detalle, elija general o un centro y use la leyenda para mostrar u ocultar líneas. El PDF guarda la vista que quede en pantalla.</p>';
  const todayInBolivia = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

  // Line chart drawn only with SVG attributes, never classes: the PDF capture redraws the SVG
  // on its own and would lose any color or visibility set from the stylesheet.
  // White card as in the NIBOL model: light grid, solid lines with filled dots, dotted marks for the goals.
  const CHART = { bg: '#ffffff', grid: '#e6e6e6', text: '#6b6b6b', mark: '#3a3a3a', axis: '#bdbdbd' };
  function lineChart({ categories, series, height = 250, width = 1040, every = 1, low: floor = null }) {
    const values = series.flatMap(line => line.values).filter(value => value !== null && value !== undefined);
    if (!values.length) return '<p class="mr-more">Sin datos para graficar.</p>';
    const low = floor ?? Math.max(0, Math.min(90, Math.floor((Math.min(...values) - 2) / 5) * 5));
    const step = 100 - low > 40 ? 20 : 5;
    const slanted = categories.length > 8;
    const left = 46, right = 72, top = 18, bottom = slanted ? 46 : 30;
    const plotW = width - left - right, plotH = height - top - bottom;
    const x = index => left + (categories.length === 1 ? plotW / 2 : index * plotW / (categories.length - 1));
    const y = value => top + (100 - value) / (100 - low) * plotH;
    const font = 'font-family="Inter, Segoe UI, Arial, sans-serif"';
    const grid = [];
    for (let value = low; value <= 100; value += step) {
      grid.push(`<line x1="${left}" x2="${width - right}" y1="${y(value)}" y2="${y(value)}" stroke="${CHART.grid}" stroke-width="1"/><text x="${left - 8}" y="${y(value) + 4}" text-anchor="end" font-size="11" fill="${CHART.text}" ${font}>${value}%</text>`);
    }
    const marks = series.some(line => line.marks) ? [[95, 'Mínimo 95%'], [98, 'Cumple 98%']].filter(([value]) => value > low).map(([value, label]) =>
      `<line x1="${left}" x2="${width - right}" y1="${y(value)}" y2="${y(value)}" stroke="${CHART.mark}" stroke-width="1.3" stroke-dasharray="4 3"/><text x="${width - right + 6}" y="${y(value) + 4}" font-size="10" font-weight="700" fill="${CHART.mark}" ${font}>${label}</text>`) : [];
    // Drawing order: unlabelled lines first, then labelled ones; a higher `z` goes on top.
    const labelled = series.filter(line => line.labels).sort((a, b) => (a.z || 0) - (b.z || 0));
    const above = (line, index) => {
      const shown = labelled.map(other => other.values[index]).filter(value => value !== null && value !== undefined);
      return line.values[index] >= Math.max(...shown);
    };
    // Lines with labels go on top, so the result is never hidden under an indicator with the same value.
    const lines = [...series.filter(line => !line.labels), ...labelled].map(line => {
      // A connected line joins the days that have a value; otherwise a day without value breaks it.
      const segments = [[]];
      line.values.forEach((value, index) => {
        if (value === null || value === undefined) { if (!line.connect && segments[segments.length - 1].length) segments.push([]); return; }
        segments[segments.length - 1].push([x(index).toFixed(1), y(value).toFixed(1)]);
      });
      const drawn = segments.filter(segment => segment.length);
      const path = drawn.map(segment => segment.map(([px, py], index) => `${index ? 'L' : 'M'}${px} ${py}`).join(' ')).join(' ');
      const base = y(low).toFixed(1);
      const fill = line.area ?? 0;
      const area = fill ? drawn.map(segment => `<path d="M${segment[0][0]} ${base} ${segment.map(([px, py]) => `L${px} ${py}`).join(' ')} L${segment[segment.length - 1][0]} ${base} Z" fill="${line.color}" fill-opacity="${fill}" stroke="none"/>`).join('') : '';
      // Two labelled lines on the same value, that day or the next to it, show one label: the one drawn on top.
      const repeated = index => labelled.some(other => labelled.indexOf(other) > labelled.indexOf(line) && [index - 1, index, index + 1].some(near =>
        other.values[near] !== null && other.values[near] !== undefined && Math.round(other.values[near]) === Math.round(line.values[index])
        && (!other.labelAt || other.labelAt(near))));
      const showLabel = index => line.labels && (!line.labelAt || line.labelAt(index)) && !repeated(index);
      const points = line.values.map((value, index) => value === null || value === undefined ? '' :
        `<circle cx="${x(index).toFixed(1)}" cy="${y(value).toFixed(1)}" r="${line.dot || 3.2}" fill="${line.color}" stroke="${CHART.bg}" stroke-width="1"><title>${esc(line.tips?.[index] || `${categories[index]} · ${line.label}: ${pct(value)}`)}</title></circle>`
        + (showLabel(index) ? `<text x="${x(index).toFixed(1)}" y="${(y(value) + (above(line, index) ? -8 : 16)).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="${line.text || line.color}" ${font}>${Math.round(value)}%</text>` : '')).join('');
      return `<g data-series="${esc(line.key)}"${line.hidden ? ' style="display:none"' : ''}>${area}<path d="${path}" fill="none" stroke="${line.color}" stroke-width="${line.width || 2}"${line.dash ? ` stroke-dasharray="${line.dash}"` : ''} stroke-linejoin="round" stroke-linecap="round"/>${points}</g>`;
    }).join('');
    const axisY = height - bottom + 14;
    const axis = categories.map((name, index) => (slanted ? index % Math.max(1, Math.ceil(every / 2)) : index % every) && index !== categories.length - 1 ? '' : slanted
      ? `<text x="${x(index).toFixed(1)}" y="${axisY}" text-anchor="end" font-size="10.5" fill="${CHART.text}" transform="rotate(-45 ${x(index).toFixed(1)} ${axisY})" ${font}>${esc(name)}</text>`
      : `<text x="${x(index).toFixed(1)}" y="${height - 8}" text-anchor="middle" font-size="11" fill="${CHART.text}" ${font}>${esc(name)}</text>`).join('');
    const base = `<line x1="${left}" x2="${width - right}" y1="${y(low)}" y2="${y(low)}" stroke="${CHART.axis}" stroke-width="1.2"/>`;
    return `<svg class="mr-lines" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${width}" height="${height}" fill="${CHART.bg}"/>${grid.join('')}${base}${marks.join('')}${lines}${axis}</svg>`;
  }
  const lineLegend = series => `<span class="mr-toggles">${series.map(line => `<button type="button" class="mr-btn mr-key${line.hidden ? '' : ' mr-on'}" data-mr-toggle="${esc(line.key)}"><i class="mr-dot" style="background:${line.color}"></i>${esc(line.label)}</button>`).join('')}</span>`;
  const pickButtons = views => `<span class="mr-toggles mr-pick-list">${views.map((view, index) => `<button type="button" class="mr-btn${index ? '' : ' mr-on'}" data-mr-pick="${esc(view.code)}">${esc(view.name)}</button>`).join('')}</span>`;
  const pickViews = (views, draw) => views.map((view, index) => `<div class="${index ? 'mr-hide' : ''}" data-pick="${esc(view.code)}">${draw(view)}</div>`).join('');

  function monthlyModel(data) {
    const month = data.month;
    const timeline = data.current?.monthTimeline || { centers: {}, closures: [] };
    const report = data.current?.reportData?.centers || [];
    const centers = Object.entries(timeline.centers).map(([code, entry]) => ({ code, ...entry })).sort(byCode);
    // Days of the month, plus any later day still counting inventories created in it; no future days.
    const [year, number] = month.split('-').map(Number);
    const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
    const counted = [...centers.flatMap(c => Object.keys(c.byDay)), ...timeline.closures.map(closure => countDayOf(closure.date))].filter(Boolean).sort();
    const today = todayInBolivia();
    const end = [`${month}-${String(last).padStart(2, '0')}`, counted[counted.length - 1] || ''].sort().pop();
    const days = [];
    for (let date = new Date(Date.UTC(year, number - 1, 1)); ; date.setUTCDate(date.getUTCDate() + 1)) {
      const key = date.toISOString().slice(0, 10);
      if (key > end) break;
      days.push(key);
    }
    const progress = entries => {
      const lines = sum(entries, c => c.lines);
      let running = 0;
      return days.map(day => {
        running += sum(entries, c => c.byDay[day]);
        return day > today || !lines ? null : running / lines * 100;
      });
    };
    const closures = timeline.closures.slice().sort((a, b) => (Date.parse(a.date) || 0) - (Date.parse(b.date) || 0));
    const groupKey = closure => closure.number ? `T${closure.number}` : 'Sin terminación';
    const groups = [...new Set(closures.map(groupKey))];
    const closuresOn = (entries, day) => { const codes = new Set(entries.map(c => c.code)); return closures.filter(closure => codes.has(closure.center) && countDayOf(closure.date) === day); };
    const closedProgress = entries => {
      const inventories = sum(entries, c => c.inventories);
      let running = 0;
      return days.map(day => {
        running += closuresOn(entries, day).length;
        return day > today || !inventories ? null : running / inventories * 100;
      });
    };
    return { month, days, today, centers, closures, groups, groupKey, progress, closedProgress, closuresOn, report };
  }

  // Overlapping areas over the days of the month: lines counted and inventories closed, both cumulative.
  function progressSeries(model, view) {
    const counted = model.progress(view.entries), closed = model.closedProgress(view.entries);
    const lastOf = values => values.reduce((found, value, index) => value === null ? found : index, -1);
    const dailyLines = model.days.map(day => sum(view.entries, c => c.byDay[day]));
    const dailyClosed = model.days.map(day => model.closuresOn(view.entries, day).length);
    const tip = (values, daily, what, unit) => model.days.map((day, index) => values[index] === null ? '' :
      `${view.name} · ${dayLabel(day)}: ${share(values[index])} ${what} · ${qty(daily[index])} ${unit} ese día`);
    return [
      { key: 'counted', label: 'Líneas contadas', color: '#2a7de1', labels: true, width: 2.5, dot: 2.6, z: 1, values: counted,
        tips: tip(counted, dailyLines, 'de las líneas contadas', 'líneas'), labelAt: index => index === lastOf(counted) || (dailyLines[index] > 0 && index % 5 === 0) },
      { key: 'closed', label: 'Inventarios cerrados', color: '#0aa889', labels: true, width: 2.5, dot: 2.6, values: closed,
        tips: tip(closed, dailyClosed, 'de los inventarios cerrados', 'cierres'), labelAt: index => index === lastOf(closed) || dailyClosed[index] > 0 }
    ];
  }
  const progressArea = (model, view, { width = 1040, height = 190, every = 3 } = {}) =>
    lineChart({ categories: model.days.map(dayLabel), series: progressSeries(model, view), width, height, every, low: 0 });
  const progressViews = model => [{ code: 'ALL', name: 'General', entries: model.centers }, ...model.centers.map(c => ({ code: c.code, name: c.name, entries: [c] }))];

  function progressChart(model) {
    const views = progressViews(model);
    return `<div class="mr-controls">${pickButtons(views)}${lineLegend(progressSeries(model, views[0]))}</div>${pickViews(views, view => progressArea(model, view))}${interactiveNote}`;
  }

  // Every center on one time axis, one line with markers each.
  const CENTER_COLORS = ['#2a7de1', '#f07030', '#0aa889', '#d89c00', '#e0559a', '#7b5cd6', '#e04040', '#18a53a', '#5b6b7f', '#00a3c4', '#b0662a', '#9c4fb0', '#7fa32a', '#c23b6e'];
  function centersChart(model) {
    const series = model.centers.map((c, index) => {
      const values = model.progress([c]);
      return { key: `c-${c.code}`, label: c.name, color: CENTER_COLORS[index % CENTER_COLORS.length], width: 2, dot: 2.6, values,
        tips: model.days.map((day, i) => values[i] === null ? '' : `${c.name} · ${dayLabel(day)}: ${share(values[i])} de las líneas contadas`) };
    });
    return `<div class="mr-controls">${lineLegend(series)}</div>${lineChart({ categories: model.days.map(dayLabel), series, height: 330, every: 2, low: 0 })}${interactiveNote}`;
  }

  // Time series of results: each closed inventory sits on the day it closed.
  function closureViews(model) {
    const make = (code, name, list) => ({ code, name, count: list.length, perDay: model.days.map(day => list.filter(closure => countDayOf(closure.date) === day)) });
    return [make('ALL', 'General', model.closures), ...model.centers.map(c => make(c.code, c.name, model.closures.filter(closure => closure.center === c.code)))];
  }
  function closureSeries(model, view, { allVisible = false } = {}) {
    const mean = values => values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
    // Keep same-day inventories distinct in the calculation; the chart point is
    // their arithmetic mean, never a pooled result across unrelated inventories.
    const groups = view.perDay.map(list => list.length ? {
      units: mean(list.map(closure => closureIndicators(closure).units).filter(value => value !== null)),
      codes: mean(list.map(closure => closureIndicators(closure).codes).filter(value => value !== null)),
      money: mean(list.map(closure => closureIndicators(closure).money).filter(value => value !== null)),
      result: mean(list.map(closure => lowestOf(closureIndicators(closure))).filter(value => value !== null))
    } : null);
    const names = view.perDay.map(list => list.map(closure => `${closure.type || 'Inventario'} · ${closure.name || closure.id} · ${model.groupKey(closure)}`).join(', '));
    const line = (key, label, color, extra = {}) => {
      const values = groups.map(i => i === null ? null : key === 'result' ? i.result : i[key]);
      return { key, label, color, width: 2, connect: true, values, ...extra,
        tips: values.map((value, index) => value === null ? '' : `${view.name} · ${dayLabel(model.days[index])} (${names[index]}) · ${label.toLowerCase()}: ${pct(value)}`) };
    };
    return [
      line('result', 'Resultado', '#2a7de1', { labels: true, marks: true, width: 2.5 }),
      line('units', 'Unidades correctas', '#0aa889'),
      line('codes', 'Códigos correctos', '#f07030'),
      line('money', 'Valor correcto', '#d89c00', { hidden: !allVisible })
    ];
  }
  const closureLine = (model, view, { width = 1040, height = 215, every = 3, allVisible = false } = {}) => view.count
    ? lineChart({ categories: model.days.map(dayLabel), series: closureSeries(model, view, { allVisible }), width, height, every })
    : '<p class="mr-more">Sin inventarios cerrados en el mes.</p>';

  function closureChart(model) {
    const views = closureViews(model);
    return `<div class="mr-controls">${pickButtons(views)}${lineLegend(closureSeries(model, views[0]))}</div>${pickViews(views, view => closureLine(model, view))}${interactiveNote}`;
  }

  // The PDF keeps only what is on screen, so every center also gets its own fixed charts, with every line shown.
  function centerCharts(model) {
    const progress = progressViews(model).slice(1), closures = closureViews(model).slice(1);
    const keys = [...progressSeries(model, progress[0] || { entries: [], name: '' }), ...closureSeries(model, { perDay: [], code: '', name: '' }, { allVisible: true })];
    const legend = `<div class="mr-legend">${keys.map(line => `<span><i style="background:${line.color}"></i>${esc(line.label)}</span>`).join('')}<span>Líneas punteadas: metas de 95% y 98%.</span></div>`;
    const blocks = progress.map((view, index) => {
      const entry = view.entries[0];
      const line = `${qty(entry.counted)} de ${qty(entry.lines)} líneas contadas · ${qty(entry.closed)} de ${qty(entry.inventories)} inventarios cerrados`;
      return `<section class="mr-panel mr-center-block"><h3>${esc(view.name)} <small class="mr-more">${line}</small></h3>
        <div class="mr-row mr-c2"><div><p class="mr-more">Avance del conteo y de los cierres (acumulado)</p>${progressArea(model, view, { width: 505, height: 178, every: 6 })}</div>
        <div><p class="mr-more">Resultado de cada inventario cerrado, en su día de cierre</p>${closureLine(model, closures[index], { width: 505, height: 178, every: 6, allVisible: true })}</div></div></section>`;
    }).join('');
    return `${legend}${blocks}`;
  }

  function progressTable(model) {
    const rows = model.centers.map(c => {
      const lastDay = Object.keys(c.byDay).sort().pop();
      const part = c.lines ? c.counted / c.lines * 100 : null;
      return `<tr><td class="mr-strong">${esc(c.name)}</td><td class="num">${qty(c.closed)} de ${qty(c.inventories)}</td><td class="num">${qty(c.counted)} de ${qty(c.lines)}</td><td class="num mr-strong">${part === null ? '—' : share(part)}</td><td class="num">${lastDay ? dayLabel(lastDay) : '—'}</td></tr>`;
    }).join('');
    const total = { lines: sum(model.centers, c => c.lines), counted: sum(model.centers, c => c.counted), inventories: sum(model.centers, c => c.inventories), closed: sum(model.centers, c => c.closed) };
    return `<table data-split><thead><tr><th>Centro</th><th class="num">Inventarios cerrados</th><th class="num">Líneas contadas</th><th class="num">Avance</th><th class="num">Último conteo</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5">Sin inventarios seleccionados en el mes.</td></tr>'}</tbody>
      <tfoot><tr><td>General</td><td class="num">${qty(total.closed)} de ${qty(total.inventories)}</td><td class="num">${qty(total.counted)} de ${qty(total.lines)}</td><td class="num">${total.lines ? share(total.counted / total.lines * 100) : '—'}</td><td></td></tr></tfoot></table>`;
  }

  function closureTable(model) {
    const resultOf = closure => lowestOf(closureIndicators(closure));
    const rows = model.closures.map(closure => {
      const result = resultOf(closure);
      const center = model.centers.find(item => item.code === closure.center);
      const week = closure.number ? `Semana ${Number(closure.number) || closure.number}` : 'Sin semana';
      return `<tr><td class="mr-strong">${esc(center?.name || closure.center)}</td><td>${esc(week)}</td><td>${esc(closure.name || closure.id)}</td><td>${esc(closure.type || '—')}</td><td>${esc(dayLabel(countDayOf(closure.date)))}</td><td class="mr-cell lvl-${level(result).key}">${pct(result)}</td></tr>`;
    }).join('');
    // Average each inventory's final result once; equal suffixes across types
    // remain separate observations. ERU is intentionally excluded.
    const results = model.closures.map(resultOf).filter(value => value !== null);
    const average = results.length ? results.reduce((total, value) => total + value, 0) / results.length : null;
    return `<table class="mr-heat" data-split><thead><tr><th>Centro</th><th>Semana</th><th>Inventario</th><th>Tipo</th><th>Fecha de cierre</th><th>Resultado final</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="6">Sin inventarios cerrados.</td></tr>'}</tbody><tfoot><tr><th colspan="5">Promedio de todos los inventarios cerrados (${qty(results.length)})</th><td class="mr-cell lvl-${level(average).key}">${average === null ? '—' : pct(average)}</td></tr></tfoot></table>`;
  }

  // Codes counted by ABC class: general first, then each center.
  function classRows(model) {
    const countsOf = list => {
      const counts = {};
      list.forEach(c => (c.byClass || []).forEach(group => { counts[className(group.name)] = (counts[className(group.name)] || 0) + num(group.skus); }));
      return { counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
    };
    const centers = model.report.map(c => ({ code: c.center, name: c.name, ...countsOf([c]) })).sort(byCode);
    const rows = [{ code: 'ALL', name: 'General', ...countsOf(model.report) }, ...centers];
    const classes = [...new Set(rows.flatMap(row => Object.keys(row.counts)))].sort((a, b) =>
      (a === 'Sin clase') - (b === 'Sin clase') || (a in CLASS_COLORS ? 0 : 1) - (b in CLASS_COLORS ? 0 : 1) || a.localeCompare(b));
    const colorOf = name => CLASS_COLORS[name] || OTHER_COLORS[classes.filter(c => !(c in CLASS_COLORS)).indexOf(name) % OTHER_COLORS.length];
    return { rows, classes, colorOf };
  }

  function classChart(mix) {
    const legend = `<div class="mr-legend">${mix.classes.map(name => `<span><i style="background:${mix.colorOf(name)}"></i>Clase ${esc(name)}</span>`).join('')}</div>`;
    const rows = mix.rows.map(row => `<div class="mr-cls-row"><span class="mr-cls-month">${esc(row.code === 'ALL' ? 'General' : row.code)}</span><div class="mr-cls-bar">${row.total ? mix.classes.filter(name => row.counts[name]).map(name => {
      const part = row.counts[name] / row.total * 100;
      return `<i style="width:${part}%;background:${mix.colorOf(name)}" data-tip="${esc(`${row.name} · clase ${name}: ${share(part)} (${qty(row.counts[name])} de ${qty(row.total)} códigos)`)}">${part >= 8 ? `${esc(name)} ${share(part)}` : ''}</i>`;
    }).join('') : '<em>Sin códigos inventariados</em>'}</div><span class="mr-cls-total">${qty(row.total)} códigos</span></div>`).join('');
    return `${legend}<div class="mr-cls">${rows}</div>`;
  }

  function classTable(mix) {
    const rows = mix.rows.map(row => `<tr${row.code === 'ALL' ? ' class="mr-strong"' : ''}><td class="mr-strong">${esc(row.name)}</td>${mix.classes.map(name => `<td class="num">${row.total && row.counts[name] ? `${share(row.counts[name] / row.total * 100)} <small class="mr-more">(${qty(row.counts[name])})</small>` : '—'}</td>`).join('')}<td class="num mr-strong">${qty(row.total)}</td></tr>`).join('');
    return `<table data-split><thead><tr><th>Centro</th>${mix.classes.map(name => `<th class="num">Clase ${esc(name)}</th>`).join('')}<th class="num">Códigos</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  function monthlyEruSheet(right, reportData) {
    const centers = reportData?.centers || [];
    const total = {
      evaluated: sum(centers, c => c.eru?.evaluated),
      exact: sum(centers, c => c.eru?.exact),
      causes: Object.fromEntries(CAUSE_KEYS.map(key => [key, sum(centers, c => c.eru?.causes?.[key])]))
    };
    return sheet('Consolidado ERU', right, `
      <div class="mr-row mr-c13">
        ${kpi({ label: 'Ubicación correcta (ERU)', value: pct(ratio(total.exact, total.evaluated)), line: `${qty(total.exact)} de ${qty(total.evaluated)} códigos por almacén`, cls: 'top-info' })}
        ${panel('Causas de la baja', causeTable(total))}
      </div>
      ${panel('Resultado por centro', `${eruGroups('Centro', centers)}${causeLegend}`, 'mr-plain')}`,
    'Cada código se evalúa por almacén. ERU se presenta como indicador independiente y no forma parte del resultado ERI.');
  }

  function renderMonthly(data) {
    const model = monthlyModel(data);
    const label = monthLabel(data.month);
    const right = `Inventarios creados en ${esc(label)}`;
    const total = {
      units: sum(model.report, c => c.units), unitsExact: sum(model.report, c => c.unitsExact),
      skus: sum(model.report, c => c.skus), skusExact: sum(model.report, c => c.skusExact),
      value: sum(model.report, c => c.value), valueExact: sum(model.report, c => c.valueExact ?? indicators(c).valueExact)
    };
    const result = model.report.length ? lowestOf(indicators(total)) : null;
    const lines = sum(model.centers, c => c.lines), counted = sum(model.centers, c => c.counted);
    const inventories = sum(model.centers, c => c.inventories), closed = sum(model.centers, c => c.closed);
    const selectedCount = Array.isArray(data.selectedInventories) ? data.selectedInventories.length : null;
    const scope = selectedCount !== null
      ? `Selección manual de ${qty(selectedCount)} inventarios creados en el mes. El avance incluye sus conteos abiertos y cerrados.`
      : 'Solo los inventarios seleccionados en el dashboard y creados en el mes, abiertos y cerrados.';
    const page1 = sheet(`Informe mensual · ${label}`, right, `
      <div class="mr-row mr-c4">
        ${kpi({ label: 'Resultado del mes', value: result === null ? '—' : pct(result), status: level(result), pair: [null, result], line: model.report.length ? 'El menor de unidades, códigos y valor correctos' : 'Sin inventarios cerrados' })}
        ${kpi({ label: 'Avance del conteo', value: lines ? share(counted / lines * 100) : '—', line: `${qty(counted)} de ${qty(lines)} líneas contadas`, cls: 'top-info' })}
        ${kpi({ label: 'Inventarios cerrados', value: `${qty(closed)} de ${qty(inventories)}`, line: `${qty(inventories - closed)} todavía abiertos`, cls: 'top-info' })}
        ${kpi({ label: 'Códigos inventariados', value: qty(total.skus), line: `En ${qty(model.report.length)} ${model.report.length === 1 ? 'centro' : 'centros'} con cierre`, cls: 'top-info' })}
      </div>
      ${panel('Avance del mes · líneas contadas e inventarios cerrados, porcentaje acumulado', progressChart(model), 'mr-interactive')}
      ${panel('Avance de cada centro', progressTable(model), 'mr-plain')}`, `${scope} Cada línea cuenta el día de su primer conteo; cada inventario, el día de su cierre.`);
    const page2 = sheet('Resultado de cada inventario cerrado', right, `
      ${panel('Resultado en el día de cada cierre · general o un centro', closureChart(model), 'mr-interactive')}
      ${panel('Resultado de cada centro por terminación', `${scaleLegend}${closureTable(model)}`, 'mr-plain')}`,
      'Resultado: el menor de unidades, códigos y valor correctos. Solo cuentan los inventarios cerrados.');
    const mix = classRows(model);
    const page3 = sheet('Clasificación de los códigos inventariados', right, `
      ${panel('Porcentaje de códigos de cada clase · general y por centro', classChart(mix), 'mr-interactive')}
      ${panel('Detalle por centro', classTable(mix), 'mr-plain')}`, 'Porcentaje sobre los códigos por almacén revisados en los inventarios cerrados del mes, según la clasificación ABC del inventario.');
    const current = data.current?.reportData;
    const inv = { id: `MENSUAL-${data.month}`, name: `Informe mensual ${label}`, center: current?.centers?.[0]?.center || '', type: data.type || 'TODOS', status: 'COMPLETO' };
    // These are the original report sheets 7–10: omit detail pages 2–5 after
    // removing monthly sheets 2 and 4 above. The consolidated report's old ERU
    // sheet is omitted too because the new monthly ERU sheet replaces it.
    const detail = !current?.centers?.length ? sheet(`Detalle de ${label}`, right, `<p class="mr-empty">No hay inventarios cerrados creados en ${esc(label)}.</p>`, 'Sin datos para el detalle del mes.')
      : current.centers.length > 1 ? renderConsolidated(inv, data.current, current, { omitPages: [1, 2, 3, 4, 5] })
        : renderCenter(inv, data.current, current.centers[0], { omitPages: [1, 2, 3, 4] });
    const eru = monthlyEruSheet(right, current);
    return [page1, page2, page3, eru, detail].join('');
  }
  // A date-only value is that calendar day, not midnight UTC.
  const countDayOf = value => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ''))) return String(value);
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date) : '';
  };

  // Charts react in the preview; whatever is on screen is what the PDF captures.
  function bindInteractions(container) {
    if (!container || container.dataset.mrInteractive) return;
    container.dataset.mrInteractive = 'true';
    container.addEventListener('click', event => {
      const button = event.target.closest('[data-mr-toggle], [data-mr-pick]');
      const area = button?.closest('.mr-panel');
      if (!area) return;
      if (button.dataset.mrToggle) {
        // Inline display, because the PDF capture of an SVG ignores the stylesheet.
        const off = button.classList.toggle('mr-on') === false;
        area.querySelectorAll(`[data-series="${button.dataset.mrToggle}"]`).forEach(node => { node.style.display = off ? 'none' : ''; });
        return;
      }
      area.querySelectorAll('[data-mr-pick]').forEach(node => node.classList.toggle('mr-on', node === button));
      area.querySelectorAll('[data-pick]').forEach(node => node.classList.toggle('mr-hide', node.dataset.pick !== button.dataset.mrPick));
    });
  }

  window.ManagementReport = {
    level,
    worst,
    indicators,
    // The final result of each center in the current cut, by code. The dashboard draws the same figures as the report.
    centerResults(data) {
      return (data?.centers || []).map(c => ({
        code: c.center, name: c.name || c.center, value: lowestOf(indicators(c)), level: result(c),
        forcedLabel: (c.durations || []).map(row => row.forcedLabel).filter(Boolean).join(' · ')
      })).sort(byCode);
    },
    bindInteractions,
    renderMonthly(data) {
      const pageRule = '<style>@media print { @page { size: A4 landscape; margin: 0; } }</style>';
      return `${pageRule}<div class="mr-report">${renderMonthly(data)}</div>`;
    },
    kind(metrics) {
      return (metrics?.reportData?.centers || []).length > 1 ? 'consolidado' : 'centro';
    },
    render(inv, metrics) {
      const data = metrics?.reportData;
      const pageRule = '<style>@media print { @page { size: A4 landscape; margin: 0; } }</style>';
      if (!data?.centers?.length) {
        return `${pageRule}<div class="mr-report">${sheet('Informe de inventario', '', '<p class="mr-empty">No hay datos auditados para este filtro.</p>', 'Datos insuficientes para evaluar el cumplimiento.')}</div>`;
      }
      const html = data.centers.length > 1 ? renderConsolidated(inv, metrics, data) : renderCenter(inv, metrics, data.centers[0]);
      return `${pageRule}<div class="mr-report">${html}</div>`;
    },
    // Moves what does not fit into continuation sheets, splitting long tables by rows.
    paginate(container) {
      const report = container?.querySelector?.('.mr-report');
      if (!report) return;
      const continuation = source => {
        const next = source.cloneNode(true);
        next.querySelector('.mr-body').replaceChildren();
        source.after(next);
        return next;
      };
      const splitTable = (block, table, limit) => {
        const rows = Array.from(table.tBodies[0]?.rows || []);
        const footHeight = table.tFoot ? table.tFoot.getBoundingClientRect().height : 0;
        const index = rows.findIndex(row => row.getBoundingClientRect().bottom + footHeight > limit);
        if (index <= 0) return null;
        const rest = block.cloneNode(true);
        const restTable = rest.matches('table[data-split]') ? rest : rest.querySelector('table[data-split]');
        Array.from(restTable.tBodies[0].rows).slice(0, index).forEach(row => row.remove());
        rows.slice(index).forEach(row => row.remove());
        table.tFoot?.remove();
        const heading = rest.querySelector?.('h3');
        if (heading) heading.textContent += ' (continuación)';
        return rest;
      };
      let sheet = report.querySelector('.mr-sheet');
      while (sheet) {
        const body = sheet.querySelector('.mr-body');
        const limit = body.getBoundingClientRect().bottom - parseFloat(getComputedStyle(body).paddingBottom || 0);
        const children = Array.from(body.children);
        const overflowing = () => children.findIndex(child => child.getBoundingClientRect().bottom > limit + 0.5);
        let index = overflowing();
        // A sheet with signatures tightens up first, so they stay with the diagnosis they sign.
        const signsAt = children.findIndex(child => child.classList.contains('mr-signs'));
        if (index >= 0 && signsAt >= 0) {
          sheet.classList.add('mr-tight');
          index = overflowing();
          if (index === signsAt && index > 0) index -= 1;
        }
        if (index >= 0) {
          const child = children[index];
          const table = child.matches('table[data-split]') ? child : child.querySelector('table[data-split]');
          const rest = table ? splitTable(child, table, limit) : null;
          const movable = children.slice(rest ? index + 1 : index);
          if (rest || index > 0) {
            const next = continuation(sheet);
            const nextBody = next.querySelector('.mr-body');
            if (rest) nextBody.appendChild(rest);
            movable.forEach(node => nextBody.appendChild(node));
          }
        }
        sheet = sheet.nextElementSibling;
      }
      const sheets = Array.from(report.querySelectorAll('.mr-sheet'));
      sheets.forEach((page, i) => { page.querySelector('.mr-page-no').textContent = `${i + 1} / ${sheets.length}`; });
    }
  };
})();
