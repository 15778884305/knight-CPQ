/* ============================================================
   app.js — Knight 报价系统 · 交互与本地存储
   纯前端：数据存于浏览器 localStorage，可部署 GitHub Pages
   黑金主题 · 化妆品 OEM 成本核算
   ============================================================ */
(function () {
  'use strict';

  const STORE_KEY = 'knight-quotes-v1';

  /* ---------- 工具 ---------- */
  let _seq = 0;
  function uid() { return 'id' + Date.now().toString(36) + (_seq++).toString(36); }
  function fmtDate(d) {
    const dt = d instanceof Date ? d : new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
  }
  function genNumber() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const base = `${d.getFullYear()}${p(d.getMonth() + 1)}`;
    const rand = String(Math.floor(Math.random() * 900) + 100);
    return `QT-${base}-${rand}`;
  }

  /* ---------- 模板（参考化妆品品类成本结构：内料/包材/中包/加工/其他） ---------- */
  const TEMPLATES = {
    cream:  { name: '膏霜/乳液类', spec: '50g/瓶',  unit: '瓶', material: 8.0,  pkgPrimary: 3.0, pkgMiddle: 0.6, pkgInner: 1.2, pkgOuter: 2.5, perCarton: 72,  processing: 1.5, other: 1.0, moq: 3000,  quoteQty: 5000 },
    liquid: { name: '水剂/精华类', spec: '30ml/瓶', unit: '瓶', material: 6.0,  pkgPrimary: 3.5, pkgMiddle: 0.8, pkgInner: 1.2, pkgOuter: 2.5, perCarton: 96,  processing: 1.2, other: 1.0, moq: 5000,  quoteQty: 10000 }
  };

  /* ---------- 数据工厂 ---------- */
  function makeItem(tpl) {
    const it = {
      id: uid(), name: '', spec: '', unit: '支',
      moq: 0, quoteQty: 0,
      material: 0, pkgPrimary: 0, pkgMiddle: 0, pkgInner: 0, pkgOuter: 0, perCarton: 0,
      processing: 0, other: 0, tiers: []
    };
    if (tpl) Object.assign(it, tpl);
    return it;
  }
  function makeQuote() {
    return {
      id: uid(),
      meta: { customer: '', company: '', number: genNumber(), date: fmtDate(new Date()), valid: '', notes: '' },
      params: { lossRate: 3, mode: 'margin', margin: 30, taxRate: 13, currency: 'CNY' },
      items: [ makeItem() ],
      updatedAt: new Date().toISOString()
    };
  }

  /* ---------- 旧数据迁移：packaging → pkgPrimary ---------- */
  function normalizeQuote(q) {
    if (!q || !Array.isArray(q.items)) return q;
    q.items.forEach((it) => {
      if (it.pkgPrimary == null && it.packaging != null) {
        it.pkgPrimary = it.packaging;
        delete it.packaging;
      }
      if (it.perCarton == null) it.perCarton = 0;
    });
    return q;
  }

  /* ---------- 状态 ---------- */
  let quotes = loadStore();
  let current = null;

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.length) return arr.map(normalizeQuote);
      }
    } catch (e) { /* ignore */ }
    // 兼容旧 key
    try {
      const raw2 = localStorage.getItem('cosmetic-quotes-v1');
      if (raw2) {
        const arr = JSON.parse(raw2);
        if (Array.isArray(arr) && arr.length) {
          localStorage.setItem(STORE_KEY, raw2);
          return arr.map(normalizeQuote);
        }
      }
    } catch (e) { /* ignore */ }
    return [ makeQuote() ];
  }
  let _saveTimer = null;
  function persist() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(quotes)); } catch (e) { /* quota */ }
  }
  function persistDebounced() {
    clearTimeout(_saveTimer);
    _saveTimer = setTimeout(persist, 300);
  }

  function setCurrent(id) {
    current = quotes.find((q) => q.id === id) || quotes[0] || (quotes.push(makeQuote()), quotes[0]);
  }

  /* ---------- DOM 引用 ---------- */
  const $ = (sel) => document.querySelector(sel);
  const el = {
    list: $('#quote-list'),
    itemsBody: $('#items-body'),
    customer: $('#f-customer'), company: $('#f-company'), number: $('#f-number'),
    date: $('#f-date'), valid: $('#f-valid'), notes: $('#f-notes'),
    loss: $('#f-loss'), margin: $('#f-margin'), tax: $('#f-tax'), currency: $('#f-currency'),
    lRate: $('#l-rate'), tpl: $('#tpl-select'),
    sumCost: $('#sum-cost'), sumPre: $('#sum-pretax'), sumTax: $('#sum-tax'),
    sumTotal: $('#sum-total'), sumMargin: $('#sum-margin'),
    chart: $('#chart'), legend: $('#legend')
  };

  /* ---------- 渲染：侧栏列表 ---------- */
  function renderSidebar() {
    if (!quotes.length) { el.list.innerHTML = '<div class="quote-empty">暂无报价单</div>'; return; }
    el.list.innerHTML = quotes.map((q) => {
      const title = q.meta.customer || q.meta.number || '未命名报价';
      const meta = [q.meta.number, q.meta.date].filter(Boolean).join(' · ');
      return `<div class="quote-item ${q.id === current.id ? 'active' : ''}" data-open="${q.id}">
        <div class="qi-name">${escapeHtml(title)}</div>
        <div class="qi-meta">${escapeHtml(meta)}</div>
        <button class="qi-del" data-del="${q.id}" title="删除">×</button>
      </div>`;
    }).join('');
  }

  /* ---------- 渲染：编辑区（meta + params） ---------- */
  function renderMetaParams() {
    const m = current.meta, p = current.params;
    el.customer.value = m.customer || '';
    el.company.value = m.company || '';
    el.number.value = m.number || '';
    el.date.value = m.date || '';
    el.valid.value = m.valid || '';
    el.notes.value = m.notes || '';
    el.loss.value = p.lossRate;
    el.margin.value = p.margin;
    el.tax.value = p.taxRate;
    el.currency.value = p.currency;
    document.querySelectorAll('input[name="mode"]').forEach((r) => { r.checked = r.value === p.mode; });
    updateRateLabel();
  }

  function updateRateLabel() {
    const mode = document.querySelector('input[name="mode"]:checked').value;
    el.lRate.firstChild.textContent = (mode === 'margin' ? '利润率 (%)' : '加价率 (%)') + ' ';
  }

  /* ---------- 渲染：产品明细行 ---------- */
  function renderItems() {
    el.itemsBody.innerHTML = current.items.map((it) => rowHtml(it)).join('');
  }
  function rowHtml(it) {
    const v = (x) => (x == null ? '' : x);
    return `
    <tr data-item="${it.id}">
      <td data-label="产品" class="cell-name">
        <input class="name-input" data-field="name" value="${escapeAttr(it.name)}" placeholder="产品名称" />
        <div class="row-toggles">
          <button class="row-tier-toggle" data-action="toggle-tier">阶梯报价</button>
          <button class="row-pkg-toggle" data-action="toggle-pkg">包装明细</button>
        </div>
      </td>
      <td data-label="规格"><input data-field="spec" value="${escapeAttr(it.spec)}" placeholder="如 50g/瓶" /></td>
      <td data-label="单位"><input data-field="unit" value="${escapeAttr(it.unit)}" placeholder="支" style="min-width:48px" /></td>
      <td data-label="起订量"><input type="number" data-field="moq" value="${v(it.moq)}" min="0" /></td>
      <td data-label="数量"><input type="number" data-field="quoteQty" value="${v(it.quoteQty)}" min="0" /></td>
      <td data-label="原料"><input type="number" data-field="material" value="${v(it.material)}" min="0" step="0.01" /></td>
      <td data-label="内包材"><input type="number" data-field="pkgPrimary" value="${v(it.pkgPrimary)}" min="0" step="0.01" title="内包材（瓶/管/盖），元/件" /></td>
      <td class="cell-pkgmid" data-label="中包">
        <input type="number" data-field="pkgMiddle" value="${v(it.pkgMiddle)}" min="0" step="0.01" title="中包（彩盒/中盒），元/件" />
        <span class="cell-warn" id="warn-${it.id}" hidden>需配外箱</span>
      </td>
      <td data-label="外箱"><input type="number" data-field="pkgOuter" value="${v(it.pkgOuter)}" min="0" step="0.01" title="外箱（物流箱），元/箱" /></td>
      <td data-label="加工"><input type="number" data-field="processing" value="${v(it.processing)}" min="0" step="0.01" /></td>
      <td data-label="其他"><input type="number" data-field="other" value="${v(it.other)}" min="0" step="0.01" title="备案/检测/打样/运费等" /></td>
      <td class="cell-num cell-unit" data-label="含税单价" id="unit-${it.id}">—</td>
      <td class="cell-num cell-amount" data-label="含税金额" id="amount-${it.id}">—</td>
      <td class="col-op"><button class="row-del" data-action="del-item" title="删除行">×</button></td>
    </tr>
    <tr class="tier-panel" data-tier-panel="${it.id}" hidden>
      <td colspan="14"></td>
    </tr>
    <tr class="pkg-panel" data-pkg-panel="${it.id}" hidden>
      <td colspan="14"></td>
    </tr>`;
  }

  /* ---------- 阶梯面板 ---------- */
  function fillTierPanel(itemId) {
    const it = findItem(itemId);
    if (!it) return;
    const panel = document.querySelector(`[data-tier-panel="${itemId}"] td`);
    if (!panel) return;
    let html = '<div class="tier-inner">';
    html += '<div class="tier-row"><strong>阶梯量报价</strong> · 按"报价数量"匹配，取折扣最大的一档</div>';
    if (it.tiers.length) {
      it.tiers.forEach((t) => {
        html += `<div class="tier-row">满
          <input type="number" data-tier="${t.id}" data-field="minQty" value="${t.minQty}" min="0" /> 件，
          单价折扣 <input type="number" data-tier="${t.id}" data-field="discount" value="${t.discount}" min="0" max="100" step="1" /> %
          <button class="tier-del" data-action="tier-del" data-tier="${t.id}" title="删除阶梯">×</button>
        </div>`;
      });
    } else {
      html += '<div class="tier-row" style="color:var(--ink-faint)">尚未设置阶梯（默认无折扣）</div>';
    }
    html += '<button class="tier-add" data-action="tier-add">＋ 添加阶梯</button>';
    html += tierPreviewHtml(it);
    html += '</div>';
    panel.innerHTML = html;
  }
  function tierPreviewHtml(it) {
    if (!it.tiers.length) return '';
    const samples = [1000, 5000, 10000, 30000, 50000];
    const rows = Calc.tierPreview(it, current.params, samples);
    let h = '<div class="tier-row" style="margin-top:6px"><strong>参考单价：</strong></div><div class="tier-row">';
    rows.forEach((r) => {
      h += `<span class="tier-preview">${r.qty.toLocaleString('zh-CN')}件 → 折扣${r.discount}% · ${Calc.formatMoney(r.unit, current.params.currency)}</span>　`;
    });
    h += '</div>';
    return h;
  }

  /* ---------- 包装明细面板 ---------- */
  function fillPkgPanel(itemId) {
    const it = findItem(itemId);
    if (!it) return;
    const panel = document.querySelector(`[data-pkg-panel="${itemId}"] td`);
    if (!panel) return;
    const perPiece = Calc.packagingPerPiece(it);
    let html = '<div class="tier-inner">';
    html += '<div class="tier-row"><strong>包装成本明细</strong> · 内包材 / 中包按"元/件"，内箱 / 外箱按"元/箱"并按装箱数摊到单件</div>';
    html += '<div class="tier-row pkg-grid">';
    html += field('内包材（瓶/管/盖）', 'pkgPrimary', it.pkgPrimary, '元/件');
    html += field('中包（彩盒/中盒）', 'pkgMiddle', it.pkgMiddle, '元/件');
    html += field('内箱', 'pkgInner', it.pkgInner, '元/箱');
    html += field('装箱数', 'perCarton', it.perCarton, '件/箱');
    html += '</div>';
    html += '<div class="tier-row" style="margin-top:4px;color:var(--ink-faint);font-size:12px">外箱已在主表「外箱」列填写；内箱 / 外箱均按箱计价，按「装箱数」摊到单件。</div>';
    if (it.pkgMiddle > 0 && it.pkgOuter === 0) {
      html += '<div class="tier-row pkg-rule-warn">⚠ 有中包必须配外箱：请在主表「外箱」列填写外箱单价与装箱数。</div>';
    }
    html += `<div class="tier-row" style="margin-top:4px"><strong>单件包装成本：</strong> <span class="tier-preview">${Calc.formatMoney(perPiece, current.params.currency)}</span> ／件</div>`;
    html += '</div>';
    panel.innerHTML = html;
  }
  function field(label, f, val, unit, warn) {
    return `<label class="pkg-field${warn ? ' pkg-field-warn' : ''}">${label}
      <span class="pkg-input"><input type="number" data-field="${f}" value="${val == null ? '' : val}" min="0" step="0.01" /> <em>${unit}</em></span>
    </label>`;
  }

  /* ---------- 查找 ---------- */
  function findItem(id) { return current.items.find((i) => i.id === id); }
  function findTier(item, tid) { return item.tiers.find((t) => t.id === tid); }

  /* ---------- 读取 UI 到状态 ---------- */
  function readMetaParams() {
    current.meta.customer = el.customer.value;
    current.meta.company = el.company.value;
    current.meta.number = el.number.value;
    current.meta.date = el.date.value;
    current.meta.valid = el.valid.value;
    current.meta.notes = el.notes.value;
    current.params.lossRate = Calc.num(el.loss.value);
    current.params.margin = Calc.num(el.margin.value);
    current.params.taxRate = Calc.num(el.tax.value);
    current.params.currency = el.currency.value;
    const mode = document.querySelector('input[name="mode"]:checked');
    if (mode) current.params.mode = mode.value;
  }

  /* ---------- 核算 + 渲染汇总 ---------- */
  function recalc() {
    const cur = current.params.currency;
    current.items.forEach((it) => {
      const c = Calc.computeItem(it, current.params);
      const u = document.getElementById('unit-' + it.id);
      const a = document.getElementById('amount-' + it.id);
      if (u) u.textContent = Calc.formatMoney(c.taxUnit, cur);
      if (a) a.textContent = Calc.formatMoney(c.lineTotal, cur);
      // 联动提示：有中包就必须配外箱（按箱计价，装箱数摊到单件）
      const warn = document.getElementById('warn-' + it.id);
      if (warn) warn.hidden = !(it.pkgMiddle > 0 && it.pkgOuter === 0);
    });
    const result = Calc.computeQuote(current);
    el.sumCost.textContent = Calc.formatMoney(result.totals.totalCostLoss, cur);
    el.sumPre.textContent = Calc.formatMoney(result.totals.totalPreTax, cur);
    el.sumTax.textContent = Calc.formatMoney(result.totals.totalTax, cur);
    el.sumTotal.textContent = Calc.formatMoney(result.totals.totalAmount, cur);
    el.sumMargin.textContent = Calc.formatPercent(result.totals.overallMargin * 100, 1);
    drawChart(result.composition, cur);
  }

  /* ---------- 成本构成环形图（6 段：金→中性渐变） ---------- */
  const CHART_COLORS = ['#e9cf94', '#cda968', '#a9854c', '#7d8a96', '#5f6873', '#454c55'];
  const CHART_NAMES = ['原料', '内包材', '中包', '运输包装', '加工费', '其他'];
  function drawChart(comp, cur) {
    const vals = [comp.material, comp.pkgPrimary, comp.pkgMiddle, comp.shipping, comp.processing, comp.other];
    const total = vals.reduce((a, b) => a + b, 0);
    const r = 70, cx = 90, cy = 90, C = 2 * Math.PI * r;
    let svg = '';
    if (total <= 0) {
      svg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#26262c" stroke-width="18"/>`;
    } else {
      let offset = 0;
      vals.forEach((val, i) => {
        if (val <= 0) return;
        const len = (val / total) * C;
        svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${CHART_COLORS[i]}" stroke-width="18"
          stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 ${cx} ${cy})"/>`;
        offset += len;
      });
    }
    el.chart.innerHTML = svg;
    el.legend.innerHTML = vals.map((val, i) => {
      const pct = total > 0 ? (val / total * 100).toFixed(1) : '0.0';
      return `<li>
        <span class="dot" style="background:${CHART_COLORS[i]}"></span>
        <span class="lg-name">${CHART_NAMES[i]}</span>
        <span class="lg-val">${Calc.formatMoney(val, cur)} · ${pct}%</span>
      </li>`;
    }).join('');
  }

  /* ---------- 全量渲染 ---------- */
  function renderAll() {
    renderMetaParams();
    renderItems();
    recalc();
  }

  /* ---------- 转义 ---------- */
  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function escapeAttr(s) { return escapeHtml(s); }

  /* ---------- 提示 ---------- */
  function toast(msg) {
    let t = document.getElementById('__toast');
    if (!t) {
      t = document.createElement('div');
      t.id = '__toast';
      t.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:linear-gradient(135deg,#caa968,#e9cf94);color:#1a1408;padding:10px 18px;border-radius:10px;font-size:14px;font-weight:600;box-shadow:0 8px 26px rgba(0,0,0,.5);z-index:99;opacity:0;transition:opacity .2s,transform .2s;pointer-events:none';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.opacity = '1';
    t.style.transform = 'translateX(-50%) translateY(0)';
    clearTimeout(t._timer);
    t._timer = setTimeout(() => { t.style.opacity = '0'; t.style.transform = 'translateX(-50%) translateY(8px)'; }, 1800);
  }

  /* ---------- 导出 CSV ---------- */
  function exportCSV() {
    readMetaParams();
    const cur = current.params.currency;
    const sym = Calc.currencySymbol(cur);
    const lines = [];
    lines.push('Knight 报价单');
    lines.push('客户,' + csvCell(current.meta.customer));
    lines.push('我方公司,' + csvCell(current.meta.company));
    lines.push('报价单号,' + csvCell(current.meta.number));
    lines.push('日期,' + csvCell(current.meta.date));
    lines.push('有效期至,' + csvCell(current.meta.valid));
    lines.push('损耗率(%),' + current.params.lossRate);
    lines.push('计价方式,' + (current.params.mode === 'margin' ? '利润率' : '加价率'));
    lines.push('利润率/加价率(%),' + current.params.margin);
    lines.push('税率(%),' + current.params.taxRate);
    lines.push('币种,' + cur);
    lines.push('');
    lines.push(['产品名称','规格','单位','起订量','报价数量','原料','内包材','中包','内箱(元/箱)','外箱(元/箱)','装箱数','加工费','其他','含税单价','含税金额']
      .map(csvCell).join(','));
    const result = Calc.computeQuote(current);
    result.rows.forEach(({ item, calc }) => {
      lines.push([
        item.name, item.spec, item.unit, item.moq, item.quoteQty,
        item.material, item.pkgPrimary, item.pkgMiddle, item.pkgInner, item.pkgOuter, item.perCarton,
        item.processing, item.other,
        calc.taxUnit.toFixed(2), calc.lineTotal.toFixed(2)
      ].map(csvCell).join(','));
    });
    lines.push('');
    lines.push('成本合计(含损耗),' + result.totals.totalCostLoss.toFixed(2));
    lines.push('税前金额,' + result.totals.totalPreTax.toFixed(2));
    lines.push('税额,' + result.totals.totalTax.toFixed(2));
    lines.push('含税总额,' + result.totals.totalAmount.toFixed(2));
    lines.push('整体毛利率(%),' + (result.totals.overallMargin * 100).toFixed(1));
    const csv = '﻿' + lines.join('\r\n'); // BOM 兼容 Excel 中文
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const fname = (current.meta.number || 'quote') + '_' + (current.meta.customer || '') + '.csv';
    a.download = fname.replace(/[^\w一-龥.-]/g, '_');
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    toast('已导出 CSV');
  }
  function csvCell(s) {
    const str = String(s == null ? '' : s);
    return /[",\r\n]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
  }

  /* ---------- 打印 / PDF ---------- */
  function printQuote() {
    readMetaParams();
    const cur = current.params.currency;
    const result = Calc.computeQuote(current);
    const m = current.meta, p = current.params;
    let html = '<div style="font-family:-apple-system,\'PingFang SC\',\'Microsoft YaHei\',sans-serif;color:#1b2024;max-width:980px;margin:0 auto;padding:24px">';
    html += '<div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #b08d4f;padding-bottom:12px;margin-bottom:18px">';
    html += '<div><div style="font-size:20px;font-weight:700">Knight 报价单</div><div style="color:#7a6a45;font-size:13px;margin-top:4px">化妆品工厂成本核算</div></div>';
    html += `<div style="text-align:right;font-size:13px;color:#5d646b">单号：${escapeHtml(m.number) || '-'}<br>日期：${escapeHtml(m.date) || '-'}<br>有效期：${escapeHtml(m.valid) || '-'}</div>`;
    html += '</div>';
    html += '<div style="display:flex;gap:40px;font-size:14px;margin-bottom:18px">';
    html += `<div><div style="color:#8b9097">客户</div><div>${escapeHtml(m.customer) || '-'}</div></div>`;
    html += `<div><div style="color:#8b9097">我方公司</div><div>${escapeHtml(m.company) || '-'}</div></div>`;
    html += `<div><div style="color:#8b9097">损耗率 / ${p.mode === 'margin' ? '利润率' : '加价率'} / 税率</div><div>${p.lossRate}% / ${p.margin}% / ${p.taxRate}%</div></div>`;
    html += '</div>';
    html += '<table style="width:100%;border-collapse:collapse;font-size:12px">';
    html += '<thead><tr style="background:#f4efe4">';
    ['产品','规格','单位','数量','原料','内包材','中包','内箱/箱','外箱/箱','加工','其他','含税单价','含税金额'].forEach((h) => {
      html += `<th style="border:1px solid #ddd;padding:7px;text-align:left">${h}</th>`;
    });
    html += '</tr></thead><tbody>';
    result.rows.forEach(({ item, calc }) => {
      html += `<tr><td style="border:1px solid #ddd;padding:6px">${escapeHtml(item.name) || '-'}</td>`;
      html += `<td style="border:1px solid #ddd;padding:6px">${escapeHtml(item.spec)}</td>`;
      html += `<td style="border:1px solid #ddd;padding:6px">${escapeHtml(item.unit)}</td>`;
      html += `<td style="border:1px solid #ddd;padding:6px">${item.quoteQty}</td>`;
      html += `<td style="border:1px solid #ddd;padding:6px">${Calc.formatMoney(item.material, cur)}</td>`;
      html += `<td style="border:1px solid #ddd;padding:6px">${Calc.formatMoney(item.pkgPrimary, cur)}</td>`;
      html += `<td style="border:1px solid #ddd;padding:6px">${Calc.formatMoney(item.pkgMiddle, cur)}</td>`;
      html += `<td style="border:1px solid #ddd;padding:6px">${Calc.formatMoney(item.pkgInner, cur)}</td>`;
      html += `<td style="border:1px solid #ddd;padding:6px">${Calc.formatMoney(item.pkgOuter, cur)}</td>`;
      html += `<td style="border:1px solid #ddd;padding:6px">${Calc.formatMoney(item.processing, cur)}</td>`;
      html += `<td style="border:1px solid #ddd;padding:6px">${Calc.formatMoney(item.other, cur)}</td>`;
      html += `<td style="border:1px solid #ddd;padding:6px">${Calc.formatMoney(calc.taxUnit, cur)}</td>`;
      html += `<td style="border:1px solid #ddd;padding:6px;font-weight:600">${Calc.formatMoney(calc.lineTotal, cur)}</td></tr>`;
    });
    html += '</tbody></table>';
    html += '<div style="margin-top:18px;display:flex;justify-content:flex-end">';
    html += `<div style="font-size:14px;line-height:1.9;text-align:right">`;
    html += `成本合计（含损耗）：${Calc.formatMoney(result.totals.totalCostLoss, cur)}<br>`;
    html += `税前金额：${Calc.formatMoney(result.totals.totalPreTax, cur)}<br>`;
    html += `税额：${Calc.formatMoney(result.totals.totalTax, cur)}<br>`;
    html += `<strong style="font-size:16px;color:#9c7f4e">含税总额：${Calc.formatMoney(result.totals.totalAmount, cur)}</strong><br>`;
    html += `整体毛利率：${(result.totals.overallMargin * 100).toFixed(1)}%</div></div>`;
    if (m.notes) html += `<div style="margin-top:16px;font-size:12px;color:#5d646b">备注：${escapeHtml(m.notes)}</div>`;
    html += '</div>';
    $('#print-area').innerHTML = html;
    window.print();
  }

  /* ---------- 事件绑定 ---------- */
  function bindEvents() {
    // 顶部 / 侧栏 按钮
    document.querySelector('.topbar').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const act = btn.dataset.action;
      if (act === 'new') newQuote();
      else if (act === 'save') { persist(); toast('已保存到本机'); }
      else if (act === 'export') exportCSV();
      else if (act === 'print') printQuote();
    });
    document.querySelector('.sidebar-head').addEventListener('click', (e) => {
      if (e.target.closest('[data-action="new"]')) newQuote();
    });

    // 侧栏列表：打开 / 删除
    el.list.addEventListener('click', (e) => {
      const del = e.target.closest('[data-del]');
      if (del) {
        e.stopPropagation();
        const id = del.dataset.del;
        if (confirm('确定删除该报价单？此操作不可撤销。')) {
          const wasCurrent = current.id === id;
          quotes = quotes.filter((q) => q.id !== id);
          if (!quotes.length) quotes.push(makeQuote());
          if (wasCurrent) setCurrent(quotes[0].id);
          persist(); renderSidebar(); renderAll();
        }
        return;
      }
      const open = e.target.closest('[data-open]');
      if (open) { setCurrent(open.dataset.open); renderSidebar(); renderAll(); }
    });

    // meta / params 输入
    [el.customer, el.company, el.number, el.date, el.valid, el.notes, el.loss, el.margin, el.tax, el.currency]
      .forEach((inp) => inp.addEventListener('input', () => {
        readMetaParams(); recalc(); persistDebounced();
        if ([el.customer, el.number].includes(inp)) renderSidebar();
      }));
    el.currency.addEventListener('change', () => { readMetaParams(); recalc(); persistDebounced(); });
    document.querySelectorAll('input[name="mode"]').forEach((r) => r.addEventListener('change', () => {
      readMetaParams(); updateRateLabel(); recalc(); persistDebounced();
    }));

    // 模板
    el.tpl.addEventListener('change', () => {
      const t = TEMPLATES[el.tpl.value];
      if (t) {
        const it = makeItem(t);
        current.items.push(it);
        renderItems(); recalc(); persistDebounced();
        toast('已套用模板：' + t.name);
      }
      el.tpl.value = '';
    });

    // 明细表：输入（事件委托）
    el.itemsBody.addEventListener('input', (e) => {
      const t = e.target;
      const itemRow = t.closest('[data-item]');
      if (!itemRow) return;
      const item = findItem(itemRow.dataset.item);
      if (!item) return;
      if (t.dataset.tier) {
        const tier = findTier(item, t.dataset.tier);
        if (tier) { tier[t.dataset.field] = Calc.num(t.value); recalc(); persistDebounced(); }
        return;
      }
      if (t.dataset.field) {
        const f = t.dataset.field;
        item[f] = (f === 'name' || f === 'spec' || f === 'unit') ? t.value : Calc.num(t.value);
        recalc(); persistDebounced();
        if (f === 'quoteQty') {
          const panel = document.querySelector(`[data-tier-panel="${item.id}"]`);
          if (panel && !panel.hidden) fillTierPanel(item.id);
        }
        if (f === 'pkgPrimary' || f === 'pkgMiddle' || f === 'pkgInner' || f === 'pkgOuter' || f === 'perCarton') {
          const panel = document.querySelector(`[data-pkg-panel="${item.id}"]`);
          if (panel && !panel.hidden) fillPkgPanel(item.id);
        }
      }
    });

    el.itemsBody.addEventListener('click', (e) => {
      const act = e.target.closest('[data-action]');
      if (!act) return;
      const itemRow = e.target.closest('[data-item]');
      if (!itemRow) return;
      const item = findItem(itemRow.dataset.item);
      const action = act.dataset.action;
      if (action === 'del-item') {
        current.items = current.items.filter((i) => i.id !== item.id);
        renderItems(); recalc(); persistDebounced();
      } else if (action === 'toggle-tier') {
        const panel = document.querySelector(`[data-tier-panel="${item.id}"]`);
        if (panel) {
          panel.hidden = !panel.hidden;
          if (!panel.hidden) fillTierPanel(item.id);
        }
      } else if (action === 'toggle-pkg') {
        const panel = document.querySelector(`[data-pkg-panel="${item.id}"]`);
        if (panel) {
          panel.hidden = !panel.hidden;
          if (!panel.hidden) fillPkgPanel(item.id);
        }
      } else if (action === 'tier-add') {
        item.tiers.push({ id: uid(), minQty: 0, discount: 0 });
        fillTierPanel(item.id); recalc(); persistDebounced();
      } else if (action === 'tier-del') {
        const tid = act.dataset.tier;
        item.tiers = item.tiers.filter((t) => t.id !== tid);
        fillTierPanel(item.id); recalc(); persistDebounced();
      }
    });
  }

  /* ---------- 新建报价单 ---------- */
  function newQuote() {
    const q = makeQuote();
    quotes.push(q);
    setCurrent(q.id);
    persist(); renderSidebar(); renderAll();
    toast('已新建报价单');
  }

  /* ---------- 启动 ---------- */
  function init() {
    setCurrent(quotes[0] ? quotes[0].id : null);
    if (!current) { quotes.push(makeQuote()); setCurrent(quotes[0].id); }
    bindEvents();
    renderSidebar();
    renderAll();
    // 页面关闭前确保持久化
    window.addEventListener('beforeunload', persist);
  }
  init();
})();
