/*
 * calc.js — Knight 报价系统 · 核算引擎（纯函数，无副作用）
 *
 * 设计参考化妆品 OEM / 代工厂公开报价体系（内料 / 包材 / 加工 / 备案检测 / 其他）：
 *   单件成本 =
 *       原料
 *     + 包装(单件) = 内包材(元/件) + 中包(元/件) + 内箱(元/箱)÷装箱数 + 外箱(元/箱)÷装箱数
 *     + 加工费 + 其他(备案/检测/打样/运费等)
 *   含损耗成本 = 单件成本 × (1 + 损耗率)
 *   税前单价 =
 *       利润率模式: 含损耗成本 ÷ (1 − 利润率)
 *       加价率模式: 含损耗成本 × (1 + 加价率)
 *   阶梯折扣: 按"报价数量"匹配最小起订量档位，对税前单价打折
 *   含税单价 = 折扣后税前单价 × (1 + 税率)
 *   含税金额 = 含税单价 × 报价数量
 */

(function (global) {
  'use strict';

  // 安全数字：非有限值统一按 0 处理，避免 NaN 污染整张报价单
  function num(v) {
    const n = typeof v === 'string' ? parseFloat(v) : v;
    return Number.isFinite(n) ? n : 0;
  }

  // 单件包装成本（含按箱计价的内箱/外箱摊销）
  function packagingPerPiece(item) {
    const perCarton = Math.max(1, num(item.perCarton) || 1);
    return num(item.pkgPrimary) + num(item.pkgMiddle)
      + (num(item.pkgInner) + num(item.pkgOuter)) / perCarton;
  }

  // 单条产品明细的核算
  function computeItem(item, params) {
    const material = num(item.material);
    const packaging = packagingPerPiece(item);
    const processing = num(item.processing);
    const other = num(item.other);

    const baseCost = material + packaging + processing + other;
    const lossRate = num(params.lossRate);
    const costWithLoss = baseCost * (1 + lossRate / 100);

    const mode = params.mode === 'markup' ? 'markup' : 'margin';
    const rate = num(params.margin); // 利润率或加价率共用同一字段
    let preTaxUnit;
    if (mode === 'margin') {
      // 利润率：希望成本之外保留 rate 比例的毛利
      preTaxUnit = rate >= 100 ? costWithLoss : costWithLoss / (1 - rate / 100);
    } else {
      // 加价率：在成本上直接加价 rate
      preTaxUnit = costWithLoss * (1 + rate / 100);
    }

    const qty = Math.max(0, num(item.quoteQty));
    const discount = applicableDiscount(item.tiers, qty);
    const finalPreTaxUnit = preTaxUnit * (1 - discount / 100);

    const taxRate = num(params.taxRate);
    const taxUnit = finalPreTaxUnit * (1 + taxRate / 100);

    const linePreTax = finalPreTaxUnit * qty;
    const lineTax = linePreTax * (taxRate / 100);
    const lineTotal = linePreTax + lineTax;

    // 该行实际毛利率（基于折扣后税前单价 / 含损耗成本）
    const realizedMargin = costWithLoss > 0
      ? (finalPreTaxUnit - costWithLoss) / finalPreTaxUnit
      : 0;

    return {
      baseCost,
      packagingPerPiece: packaging,
      costWithLoss,
      preTaxUnit: finalPreTaxUnit,
      discount,
      taxUnit,
      qty,
      linePreTax,
      lineTax,
      lineTotal,
      realizedMargin
    };
  }

  // 根据报价数量匹配适用的阶梯折扣（取起订量 ≤ 数量 中折扣最大的一档）
  function applicableDiscount(tiers, qty) {
    if (!Array.isArray(tiers) || tiers.length === 0) return 0;
    let best = 0;
    for (const t of tiers) {
      const min = num(t.minQty);
      const disc = num(t.discount);
      if (qty >= min && disc > best) best = disc;
    }
    return best;
  }

  // 整张报价单汇总
  function computeQuote(quote) {
    const params = quote.params || {};
    const items = Array.isArray(quote.items) ? quote.items : [];
    const rows = items.map((it) => ({ item: it, calc: computeItem(it, params) }));

    let totalBaseCost = 0;   // 成本小计（不含损耗）
    let totalCostLoss = 0;   // 含损耗成本
    let totalPreTax = 0;
    let totalTax = 0;
    let totalAmount = 0;     // 含税总额

    // 成本构成（按报价数量加权，便于画环形图与占比）
    const composition = { material: 0, pkgPrimary: 0, pkgMiddle: 0, shipping: 0, processing: 0, other: 0 };

    for (const r of rows) {
      const it = r.item;
      const qty = r.calc.qty;
      const cw = r.calc.costWithLoss; // 单件含损耗成本
      const perCarton = Math.max(1, num(it.perCarton) || 1);
      const pp = r.calc.packagingPerPiece;
      totalBaseCost += (num(it.material) + pp + num(it.processing) + num(it.other)) * qty;
      totalCostLoss += cw * qty;
      totalPreTax += r.calc.linePreTax;
      totalTax += r.calc.lineTax;
      totalAmount += r.calc.lineTotal;
      composition.material += num(it.material) * qty;
      composition.pkgPrimary += num(it.pkgPrimary) * qty;
      composition.pkgMiddle += num(it.pkgMiddle) * qty;
      composition.shipping += (num(it.pkgInner) + num(it.pkgOuter)) / perCarton * qty;
      composition.processing += num(it.processing) * qty;
      composition.other += num(it.other) * qty;
    }

    // 整体毛利率：以含损耗成本为基准
    const overallMargin = totalPreTax > 0 ? (totalPreTax - totalCostLoss) / totalPreTax : 0;

    return {
      rows,
      totals: {
        totalBaseCost,
        totalCostLoss,
        totalPreTax,
        totalTax,
        totalAmount,
        overallMargin
      },
      composition
    };
  }

  // 货币格式化
  const CURRENCY_SYMBOLS = { CNY: '¥', USD: '$', EUR: '€', HKD: 'HK$' };
  function currencySymbol(code) {
    return CURRENCY_SYMBOLS[code] || '¥';
  }
  function formatMoney(value, currency) {
    const n = num(value);
    const sign = n < 0 ? '-' : '';
    const abs = Math.abs(n);
    const fixed = abs.toLocaleString('zh-CN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    return sign + currencySymbol(currency) + fixed;
  }
  function formatPercent(value, digits) {
    const d = digits == null ? 1 : digits;
    return (num(value)).toFixed(d) + '%';
  }

  // 阶梯报价预览：针对某个数量区间返回各档单价
  function tierPreview(item, params, sampleQtys) {
    const base = computeItem({ ...item, quoteQty: 0, tiers: [] }, params);
    const preTaxUnit = base.preTaxUnit; // 未打折前的税前单价
    return sampleQtys.map((q) => {
      const discount = applicableDiscount(item.tiers, q);
      const unit = preTaxUnit * (1 - discount / 100) * (1 + num(params.taxRate) / 100);
      return { qty: q, discount, unit };
    });
  }

  global.Calc = {
    num,
    packagingPerPiece,
    computeItem,
    computeQuote,
    applicableDiscount,
    formatMoney,
    formatPercent,
    currencySymbol,
    tierPreview
  };
})(window);
