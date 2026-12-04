/* ==========================================================================
   كسب — حاسبة المستقل المصري
   كل الحسابات محلية على الجهاز، مفيش أي بيانات بتطلع منه.
   ========================================================================== */
(function () {
  'use strict';

  /* ---------------- helpers ---------------- */
  var $ = function (id) { return document.getElementById(id); };
  var nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
  var nf2 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }
  function fmt(n) { return nf.format(Math.round(n)); }
  function fmt2(n) { return nf2.format(n); }
  function money(n, cur) { return fmt(n) + ' ' + (cur === 'USD' ? '$' : 'ج.م'); }
  function roundDown10(n) { return Math.floor(n / 10) * 10; }
  function clamp(n, a, b) { return Math.min(b, Math.max(a, n)); }
  function isoDigits(html) {
    return html.replace(/([0-9][0-9\-]{3,}[0-9])/g, '<bdi>$1</bdi>');
  }
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ==========================================================================
     محرك الضريبة — المادة 8 من قانون 91 لسنة 2005 بصيغتها المعدلة بالقانون 7 لسنة 2024
     ========================================================================== */

  /* الشرائح العادية لما الدخل الإجمالي 600 ألف أو أقل */
  var FULL = [
    { from: 0, to: 40000, rate: 0 },
    { from: 40000, to: 55000, rate: 0.10 },
    { from: 55000, to: 70000, rate: 0.15 },
    { from: 70000, to: 200000, rate: 0.20 },
    { from: 200000, to: 400000, rate: 0.225 },
    { from: 400000, to: Infinity, rate: 0.25 }
  ];

  /* فوق 600 ألف: الشرائح الدنيا بتتشال تدريجيًا حسب إجمالي الدخل،
     وأول شريحة باقية بتبدأ من أول جنيه */
  function dropTo(idx) {
    var segs = FULL.slice(idx).map(function (s) { return { from: s.from, to: s.to, rate: s.rate }; });
    segs[0].from = 0;
    return segs;
  }

  function segmentsFor(total) {
    if (total <= 600000) return FULL;
    if (total <= 700000) return dropTo(1);                                  /* بدون 0% */
    if (total <= 800000) return dropTo(2);                                  /* بدون 0% و10% */
    if (total <= 900000) return dropTo(3);                                  /* بدون 15% */
    if (total <= 1200000) return [                                          /* 22.5% من أول جنيه */
      { from: 0, to: 400000, rate: 0.225 },
      { from: 400000, to: 1200000, rate: 0.25 },
      { from: 1200000, to: Infinity, rate: 0.275 }
    ];
    return [                                                                /* 25% من أول جنيه */
      { from: 0, to: 1200000, rate: 0.25 },
      { from: 1200000, to: Infinity, rate: 0.275 }
    ];
  }

  /* يحسب الضريبة على مبلغ، بشرائح متحددة بمجموع الدخل الكلي */
  function computeTax(amount, total) {
    var segs = segmentsFor(total);
    var rows = [], tax = 0;
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      var slice = Math.max(0, Math.min(amount, s.to) - s.from);
      if (slice <= 0) continue;
      var amt = slice * s.rate;
      tax += amt;
      rows.push({ rate: s.rate, slice: slice, amount: amt, from: s.from, to: s.to });
    }
    return { tax: tax, rows: rows, segs: segs };
  }

  /* النظام المبسط — قانون 6 لسنة 2025، نسبة من الإيراد */
  var SIMPLE_LIMIT = 20000000;
  function simplifiedRate(turnover) {
    if (turnover < 500000) return 0.004;
    if (turnover < 2000000) return 0.005;
    if (turnover < 3000000) return 0.0075;
    if (turnover < 10000000) return 0.01;
    if (turnover <= SIMPLE_LIMIT) return 0.015;
    return null;
  }

  /* ==========================================================================
     الحالة
     ========================================================================== */
  var state = {
    books: 'yes',
    items: [
      { desc: 'تصميم وتطوير متجر إلكتروني — 5 صفحات', qty: 1, price: 14000 },
      { desc: 'ربط بوابة الدفع واختبار الطلبات', qty: 1, price: 4500 },
      { desc: 'تدريب الفريق على لوحة التحكم (ساعة)', qty: 2, price: 500 }
    ]
  };

  var STORE_KEY = 'kasb.v1';

  function readInputs() {
    return {
      gross: num($('gross').value),
      expenses: num($('expenses').value),
      otherIncome: num($('otherIncome').value),
      targetNet: num($('targetNet').value),
      bizExp: num($('bizExp').value),
      hoursDay: num($('hoursDay').value),
      daysMonth: num($('daysMonth').value),
      util: num($('util').value),
      taxBuffer: num($('taxBuffer').value),
      fx: num($('fx').value) || 53.9,
      projHrs: num($('projHrs').value)
    };
  }

  function save() {
    try {
      var d = readInputs();
      d.books = state.books;
      d.items = state.items;
      d.inv = {
        no: $('invNo').value, date: $('invDate').value,
        sellerName: $('sellerName').value, sellerTax: $('sellerTax').value,
        sellerPhone: $('sellerPhone').value, sellerMail: $('sellerMail').value,
        clientName: $('clientName').value, clientInfo: $('clientInfo').value,
        cur: $('invCur').value, discount: $('discount').value,
        vatOn: $('vatOn').checked, notes: $('invNotes').value
      };
      localStorage.setItem(STORE_KEY, JSON.stringify(d));
    } catch (e) { /* التخزين مش متاح، مفيش مشكلة */ }
  }

  function load() {
    var raw = null;
    try { raw = localStorage.getItem(STORE_KEY); } catch (e) { return; }
    if (!raw) return;
    var d;
    try { d = JSON.parse(raw); } catch (e) { return; }
    if (!d) return;
    ['gross', 'expenses', 'otherIncome', 'targetNet', 'bizExp', 'hoursDay', 'daysMonth', 'util', 'taxBuffer', 'fx', 'projHrs'].forEach(function (k) {
      if (d[k] !== undefined && d[k] !== null && $ (k)) $(k).value = d[k];
    });
    if (d.books) state.books = d.books;
    if (d.items && d.items.length) state.items = d.items;
    if (d.inv) {
      var inv = d.inv;
      if (inv.no) $('invNo').value = inv.no;
      if (inv.date) $('invDate').value = inv.date;
      ['sellerName', 'sellerTax', 'sellerPhone', 'sellerMail', 'clientName', 'clientInfo', 'cur', 'discount', 'notes'].forEach(function (k) {
        if (inv[k] !== undefined && $ (k)) $(k).value = inv[k];
      });
      $('vatOn').checked = !!inv.vatOn;
    }
  }

  /* ==========================================================================
     تبويب الضريبة
     ========================================================================== */
  function renderTax() {
    var d = readInputs();
    var gross = Math.max(0, d.gross);
    var expenseDeduct = state.books === 'yes'
      ? clamp(d.expenses, 0, gross)
      : gross * 0.10;

    var netRaw = Math.max(0, gross - expenseDeduct);
    var net = roundDown10(netRaw);
    var total = net + Math.max(0, d.otherIncome);

    var r = computeTax(net, total);
    var tax = r.tax;
    var eff = net > 0 ? tax / net : 0;

    $('taxDue').textContent = fmt(tax);
    $('netProfit').textContent = fmt(net) + ' ج.م';
    $('effRate').textContent = (eff * 100).toFixed(1) + '%';
    $('perMonth').textContent = fmt((gross - tax) / 12) + ' ج.م';

    $('booksHint').textContent = state.books === 'yes'
      ? 'المصروفات بتنخصم بالمستندات اللي معاك.'
      : 'من غير دفاتر القانون بيخصم 10% من الإيراد مقابل كل المصروفات، والباقي هو الوعاء.';

    /* رسم الشرائح */
    var bands = $('bands');
    bands.innerHTML = '';
    if (net > 0) {
      r.rows.forEach(function (row) {
        var pct = Math.max(2, Math.round((row.slice / net) * 100));
        var el = document.createElement('div');
        el.className = 'band-row' + (row.rate >= 0.225 ? ' hot' : '');
        el.innerHTML =
          '<span class="band-lbl">' + (row.rate === 0 ? 'معفى' : (row.rate * 100).toFixed(1).replace(/\.0$/, '') + '%') + '</span>' +
          '<span class="band-track"><span class="band-fill" style="width:' + pct + '%"></span></span>' +
          '<span class="band-val">' + fmt(row.amount) + '</span>';
        bands.appendChild(el);
      });
    }

    /* المقارنة مع النظام المبسط */
    var sRate = simplifiedRate(gross);
    var simpleTax = sRate === null ? null : gross * sRate;
    $('cmpOrdVal').textContent = fmt(tax) + ' ج.م';
    if (simpleTax === null) {
      $('cmpSimVal').textContent = 'مش متاح';
      $('cmpSimSub').textContent = 'إيرادك فوق 20 مليون جنيه';
    } else {
      $('cmpSimVal').textContent = fmt(simpleTax) + ' ج.م';
      $('cmpSimSub').textContent = 'نسبة ' + (sRate * 100).toFixed(2).replace(/0$/, '') + '% من الإيراد';
    }

    var verdict = $('verdict');
    if (simpleTax === null) {
      verdict.textContent = 'إيرادك فوق حد النظام المبسط (20 مليون جنيه)، فالحساب بيرجع للنظام العادي.';
    } else if (gross <= 0) {
      verdict.textContent = 'اكتب إيرادك السنوي عشان تشوف الفرق.';
    } else if (simpleTax < tax) {
      verdict.innerHTML = 'النظام المبسط أرخص بفرق <b>' + fmt(tax - simpleTax) + ' ج.م</b> في السنة، بس ده بيشتغل لو شروط الأهلية عليك متحققة.';
    } else {
      verdict.innerHTML = 'النظام العادي أرخص هنا بفرق <b>' + fmt(simpleTax - tax) + ' ج.م</b>. عادةً بيحصل كده لما المصروفات الموثقة بتكون كبيرة.';
    }

    var flags = $('flags');
    flags.innerHTML = '';
    var items = [];
    if (gross > 500000) {
      items.push(['', 'إيرادك عدّى 500 ألف جنيه: التسجيل في ض.ق.م بقى إلزامي (مادة 16 من قانون 67 لسنة 2016).']);
    }
    if (gross > 0) {
      items.push(['', 'التسجيل في مصلحة الضرائب خلال 30 يوم من بداية النشاط، وده مش مرتبط بحجم الدخل.']);
    }
    if (simpleTax !== null && simpleTax < tax) {
      items.push(['', 'النظام المبسط مش مسموح لو 90% أو أكتر من إيرادك من عميل واحد أو عميلين في نشاط استشاري مهني.']);
      items.push(['', 'المبسط بيلزمك بالإقرارات في وقتها والفواتير الإلكترونية، وضريبتك بتبقى نسبة قاطعة من الإيراد مش من الربح.']);
    }
    if (state.books === 'no') {
      items.push(['', 'من 29 يوليو 2026 بقى إمساك الدفاتر المنتظمة إلزامي على النشاط المهني، ما عدا المسجلين في النظام المبسط.']);
    }
    items.forEach(function (it) {
      var li = document.createElement('li');
      if (it[0] === 'no') li.className = 'no';
      li.textContent = it[1];
      flags.appendChild(li);
    });

    renderHow(net, expenseDeduct, total, r, simpleTax, sRate, gross);

    /* احتياطي الضريبة في تبويب التسعير بيتظبط من هنا */
    var buf = Math.round(clamp(eff * 100, 0, 30));
    $('taxBuffer').value = buf;
    $('bufVal').textContent = buf + '%';
    renderRate();
  }

  function renderHow(net, expenseDeduct, total, r, simpleTax, sRate, gross) {
    var html = '';
    html += '<p>الوعاء = الإيراد − المصروفات المقبولة = ' + fmt(gross) + ' − ' + fmt(expenseDeduct) + ' = <b>' + fmt(net) + ' ج.م</b> (بيتقرّب لأقرب 10 جنيه لتحت).</p>';
    html += '<table><thead><tr><th>الشريحة</th><th>المبلغ الخاضع</th><th>النسبة</th><th>الضريبة</th></tr></thead><tbody>';
    r.rows.forEach(function (row) {
      html += '<tr><td>' + (row.rate === 0 ? 'معفى' : (row.rate * 100) + '%') + '</td><td>' + fmt(row.slice) + '</td><td>' + (row.rate * 100) + '%</td><td>' + fmt(row.amount) + '</td></tr>';
    });
    html += '</tbody></table>';
    html += '<p>الإجمالي <b>' + fmt(r.tax) + ' ج.م</b>' + (total > net ? ' — والشرائح متحددة بمجموع دخلك ' + fmt(total) + ' ج.م.' : '.') + '</p>';
    if (simpleTax !== null && gross > 0) {
      html += '<p>النظام المبسط: ' + fmt(gross) + ' × ' + (sRate * 100) + '% = <b>' + fmt(simpleTax) + ' ج.م</b>، ضريبة على الإيراد مش على الربح، وبتتحسب من غير خصم مصروفات.</p>';
    }
    html += '<p>الإعفاء الشخصي 20,000 ج.م مش داخل الحساب لأنه للمرتبات بس، ولو عندك مرتب فبيتحسب في تحديد الشريحة، والضريبة هنا على دخل المهنة لوحده.</p>';
    $('howBody').innerHTML = html;
  }

  /* ==========================================================================
     تبويب تسعير الساعة
     ========================================================================== */
  function renderRate() {
    var d = readInputs();
    var fx = d.fx || 53.9;
    var util = clamp(d.util, 1, 100) / 100;
    var buf = clamp(d.taxBuffer, 0, 90) / 100;

    $('utilVal').textContent = Math.round(util * 100) + '%';

    var billable = Math.max(1, d.hoursDay * d.daysMonth * util);
    var grossNeeded = (d.targetNet + d.bizExp) / (1 - buf);
    var hourly = grossNeeded / billable;

    $('hourlyEGP').textContent = fmt(hourly);
    $('hourlyUSD').textContent = '≈ ' + fmt2(hourly / fx) + ' دولار في الساعة';
    $('dayRate').textContent = fmt(hourly * d.hoursDay) + ' ج.م';
    $('monthGross').textContent = fmt(grossNeeded) + ' ج.م';
    $('billableHrs').textContent = fmt(billable) + ' ساعة';

    var proj = hourly * Math.max(1, d.projHrs);
    $('projEGP').textContent = fmt(proj);
    $('projUSD').textContent = fmt(proj / fx);
    $('projHrsLbl').textContent = fmt(d.projHrs);

    $('fxChipVal').textContent = fmt2(fx);
  }

  /* ==========================================================================
     تبويب الفاتورة
     ========================================================================== */
  function renderItems() {
    var box = $('items');
    box.innerHTML = '';
    state.items.forEach(function (it, i) {
      var row = document.createElement('div');
      row.className = 'items-row';
      row.innerHTML =
        '<input type="text" data-i="' + i + '" data-k="desc" value="' + String(it.desc).replace(/"/g, '&quot;') + '" placeholder="وصف البند">' +
        '<input type="number" data-i="' + i + '" data-k="qty" min="0" step="1" value="' + it.qty + '">' +
        '<input type="number" data-i="' + i + '" data-k="price" min="0" step="100" value="' + it.price + '">' +
        '<button class="del" type="button" data-del="' + i + '" title="حذف">×</button>';
      box.appendChild(row);
    });

    box.querySelectorAll('input').forEach(function (inp) {
      inp.addEventListener('input', function () {
        var i = +inp.getAttribute('data-i'), k = inp.getAttribute('data-k');
        state.items[i][k] = k === 'desc' ? inp.value : num(inp.value);
        renderInvoice(); save();
      });
    });
    box.querySelectorAll('.del').forEach(function (b) {
      b.addEventListener('click', function () {
        var i = +b.getAttribute('data-del');
        if (state.items.length === 1) { state.items[0] = { desc: '', qty: 1, price: 0 }; }
        else { state.items.splice(i, 1); }
        renderItems(); renderInvoice(); save();
      });
    });
  }

  function renderInvoice() {
    var cur = $('invCur').value;
    var sym = cur === 'USD' ? '$' : 'ج.م';

    $('sSellerName').textContent = $('sellerName').value || 'اسمك';
    var phone = $('sellerPhone').value.trim();
    var mail = $('sellerMail').value.trim();
    var meta = '';
    if (phone) meta += '<bdi>' + esc(phone) + '</bdi>';
    if (mail) meta += (meta ? ' · ' : '') + '<bdi>' + esc(mail) + '</bdi>';
    $('sSellerMeta').innerHTML = meta;
    var taxNo = $('sellerTax').value.trim();
    $('sSellerTax').innerHTML = taxNo ? 'الرقم الضريبي: <bdi>' + esc(taxNo) + '</bdi>' : '';
    $('sInvNo').textContent = $('invNo').value || '—';

    var dtxt = '—';
    if ($('invDate').value) {
      var parts = $('invDate').value.split('-');
      dtxt = parts[2] + ' / ' + parts[1] + ' / ' + parts[0];
    }
    $('sInvDate').textContent = dtxt;
    $('sClientName').textContent = $('clientName').value || '—';
    $('sClientInfo').innerHTML = isoDigits(esc($('clientInfo').value || ''));

    var body = $('sBody');
    body.innerHTML = '';
    var sub = 0;
    state.items.forEach(function (it) {
      var line = Math.max(0, it.qty) * Math.max(0, it.price);
      sub += line;
      var tr = document.createElement('tr');
      tr.innerHTML = '<td>' + (it.desc || '—') + '</td>' +
        '<td class="n">' + it.qty + '</td>' +
        '<td class="n">' + money(it.price, cur) + '</td>' +
        '<td class="n">' + money(line, cur) + '</td>';
      body.appendChild(tr);
    });

    var disc = clamp(num($('discount').value), 0, sub);
    var afterDisc = sub - disc;
    var vat = $('vatOn').checked ? afterDisc * 0.14 : 0;
    var total = afterDisc + vat;

    $('sSub').textContent = money(sub, cur);
    $('sDiscRow').classList.toggle('hide', disc <= 0);
    $('sDisc').textContent = '− ' + money(disc, cur);
    $('sVatRow').classList.toggle('hide', !$('vatOn').checked);
    $('sVat').textContent = money(vat, cur);
    $('sTotal').textContent = money(total, cur);
    $('sNotes').textContent = $('invNotes').value || '';

    return { sub: sub, disc: disc, vat: vat, total: total, cur: cur, sym: sym };
  }

  function copyInvoice() {
    var t = renderInvoice();
    var lines = [];
    lines.push('فاتورة ' + ($('invNo').value || ''));
    lines.push('من: ' + ($('sellerName').value || ''));
    lines.push('إلى: ' + ($('clientName').value || ''));
    lines.push('');
    state.items.forEach(function (it) {
      if (!it.desc && !it.price) return;
      lines.push('• ' + it.desc + ' — ' + it.qty + ' × ' + money(it.price, t.cur) + ' = ' + money(it.qty * it.price, t.cur));
    });
    lines.push('');
    lines.push('المجموع: ' + money(t.sub, t.cur));
    if (t.disc > 0) lines.push('خصم: − ' + money(t.disc, t.cur));
    if (t.vat > 0) lines.push('ض.ق.م 14%: ' + money(t.vat, t.cur));
    lines.push('الإجمالي: ' + money(t.total, t.cur));
    var notes = $('invNotes').value.trim();
    if (notes) { lines.push(''); lines.push(notes); }

    var text = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast('الملخص اتنسخ، الصقه في واتساب');
      }).catch(function () { toast('مقدرتش أنسخ، جرب تاني'); });
    } else {
      toast('النسخ مش متاح في المتصفح ده');
    }
  }

  var toastT;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(function () { t.classList.remove('on'); }, 2400);
  }

  /* ==========================================================================
     التبويبات
     ========================================================================== */
  function setTab(name) {
    document.querySelectorAll('.tab').forEach(function (b) {
      var on = b.getAttribute('data-tab') === name;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('.panel').forEach(function (p) {
      p.classList.toggle('is-on', p.id === 'panel-' + name);
    });
    if (name === 'invoice') renderInvoice();
    if (name === 'rate') renderRate();
    if (name === 'tax') renderTax();
  }

  /* ==========================================================================
     التشغيل
     ========================================================================== */
  function init() {
    load();

    if (!$('invDate').value) {
      var d = new Date();
      $('invDate').value = d.toISOString().slice(0, 10);
    }

    /* تبويبات */
    document.querySelectorAll('.tab').forEach(function (b) {
      b.addEventListener('click', function () { setTab(b.getAttribute('data-tab')); });
    });

    /* الدفاتر */
    document.querySelectorAll('#booksSeg .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        state.books = b.getAttribute('data-books');
        document.querySelectorAll('#booksSeg .seg-btn').forEach(function (x) {
          x.classList.toggle('is-on', x === b);
        });
        renderTax(); save();
      });
    });
    document.querySelectorAll('#booksSeg .seg-btn').forEach(function (x) {
      x.classList.toggle('is-on', x.getAttribute('data-books') === state.books);
    });

    /* كل الحقول الرقمية */
    ['gross', 'expenses', 'otherIncome', 'targetNet', 'bizExp', 'hoursDay', 'daysMonth', 'util', 'taxBuffer', 'fx', 'projHrs'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', function () {
        if (id === 'taxBuffer') $('bufVal').textContent = Math.round(num(el.value)) + '%';
        if (id === 'util') $('utilVal').textContent = Math.round(num(el.value)) + '%';
        if (id === 'targetNet' || id === 'bizExp' || id === 'hoursDay' || id === 'daysMonth' || id === 'util' || id === 'projHrs' || id === 'fx') renderRate();
        if (id === 'taxBuffer') renderRate();
        if (id === 'gross' || id === 'expenses' || id === 'otherIncome' || id === 'fx') renderTax();
        save();
      });
    });

    /* الفاتورة */
    ['invNo', 'invDate', 'sellerName', 'sellerTax', 'sellerPhone', 'sellerMail', 'clientName', 'clientInfo', 'invCur', 'discount', 'vatOn', 'invNotes'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', function () { renderInvoice(); save(); });
      el.addEventListener('change', function () { renderInvoice(); save(); });
    });

    $('addItem').addEventListener('click', function () {
      state.items.push({ desc: '', qty: 1, price: 0 });
      renderItems(); renderInvoice(); save();
    });
    $('printInv').addEventListener('click', function () { window.print(); });
    $('copyInv').addEventListener('click', copyInvoice);
    $('resetBtn').addEventListener('click', function () {
      try { localStorage.removeItem(STORE_KEY); } catch (e) {}
      location.reload();
    });

    renderItems();
    renderTax();
    renderRate();
    renderInvoice();

    /* أدوات وضع التسجيل */
    window.kasb = {
      setTab: setTab,
      caption: function (t) {
        var c = $('caption');
        if (c) c.innerHTML = t;
      },
      set: function (id, v) {
        var el = $(id);
        if (!el) return;
        el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    };

    if (/[?&]demo=1/.test(location.search)) {
      document.body.classList.add('demo');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) { navigator.serviceWorker.register('sw.js').catch(function () {}); }
