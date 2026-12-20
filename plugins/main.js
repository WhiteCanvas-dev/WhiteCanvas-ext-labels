// labels: 利用者が作るラベル（例: 視聴状態）と選択肢（未視聴・途中・視聴済み…）を、1 本ごとにラベルにつき 1 つ付ける（T382）。
//
// 決めたこと（2026-12-19）: ラベルも選択肢も利用者が作る（選択肢は 10 まで）・1 本にラベルごと 1 つ・複数のラベルを同時に付けられる・
// 「未視聴・途中・視聴済み」は既定にせず見本として出す・自動で付け替える条件は作らない・quick-flag とは分ける。
//
// 保存の形:
//   - ラベルの定義: app.storage 'config' = { labels: [{ id, name, options: [{ id, name, color, icon }] }] }
//   - 1 本ごとの値: app.metadata
//       _sel    = {"<labelId>":"<optionId>", …}（正。名前を変えても ID なので書き換えが要らない）
//       _labels = ["視聴済み", "視聴状態/視聴済み", …]（検索用。manifest の searchFilters（label:・match: list）が引く）
//     どちらも `_` で始めて右パネルの生の表示に出さない（見せ方は metadata-panel で組み立てる）。
//     検索用に「選択肢の名前」と「ラベル/選択肢」の 2 つを持つのは、別のラベルに同じ名前の選択肢（例: 高）があっても
//     label:画質/高 で区別して引けるようにするため。名前を変えた・消したときは、当たるメディアの _labels を作り直す
//
// 右クリックのメニュー: 本体の Hook は起動のときに登録したものだけが効く（js_runtime の hook_reg_collector は
// エントリの実行中だけ集める）。あとから作ったラベルにも効くよう、「何番目のラベルの何番目の選択肢」の枠で
// Hook を先に登録しておき、押されたときに今の定義から引く。メニューの項目は消す API が無いので、
// 使わなくなった枠は mediaType に当たらない値を入れて隠す（同じ actionHook で登録し直すと置き換わる）。

var EXT_ID = 'labels';
var MAX_LABELS = 10;
var MAX_OPTIONS = 10;
var KEY_SEL = '_sel';
var KEY_SEARCH = '_labels';
var STORAGE_CONFIG = 'config';
/** どのメディアの種類にも当たらない値。消せないメニューの項目を隠すのに使う */
var HIDDEN_MEDIA_TYPE = '__labels-hidden__';
var NAME_MAX = 40;
// 印の長さ（UTF-16 の単位）。肌の色や ZWJ でつないだ絵文字は 1 文字でも 10 を超えるので、余裕を持たせる
var ICON_MAX = 16;
var QUERY_PAGE = 500;

var config = null;
var currentMediaId = null;
var currentSource = 'panel';

function t(key, params) { return app.i18n.t(key, params); }

function esc(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

// ── 定義の読み書き ──────────────────────────────────────────────────────

function newId(prefix) {
  return prefix + Date.now().toString(36) + Math.floor(Math.random() * 1e8).toString(36);
}

function validId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,48}$/.test(id);
}

function validColor(c) {
  return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c);
}

function cleanName(s) {
  return String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim();
}

/** 印を ICON_MAX までに縮める。絵文字のサロゲートペアを途中で切らないよう、コードポイント単位で数える */
function cleanIcon(s) {
  var out = '';
  var chars = Array.from(cleanName(s));
  for (var i = 0; i < chars.length; i++) {
    if (out.length + chars[i].length > ICON_MAX) break;
    out += chars[i];
  }
  return out;
}

/** 保存済みの定義を、壊れた所を捨てて読む（手で書き換えられていても動くように） */
function normalize(raw) {
  var out = { labels: [] };
  var labels = raw && Array.isArray(raw.labels) ? raw.labels : [];
  var usedL = {};
  labels.slice(0, MAX_LABELS).forEach(function (l) {
    if (!l || !validId(l.id) || usedL[l.id]) return;
    var name = cleanName(l.name);
    if (!name) return;
    usedL[l.id] = true;
    var usedO = {};
    var options = [];
    (Array.isArray(l.options) ? l.options : []).slice(0, MAX_OPTIONS).forEach(function (o) {
      if (!o || !validId(o.id) || usedO[o.id]) return;
      var oname = cleanName(o.name);
      if (!oname) return;
      usedO[o.id] = true;
      options.push({
        id: o.id,
        name: oname,
        color: validColor(o.color) ? o.color.toLowerCase() : '#6b7280',
        icon: cleanIcon(o.icon),
      });
    });
    out.labels.push({ id: l.id, name: name, options: options });
  });
  return out;
}

function loadConfig() {
  if (config) return config;
  var raw = null;
  try {
    var s = app.storage.get(STORAGE_CONFIG);
    raw = s ? JSON.parse(s) : null;
  } catch (e) {
    console.warn('[labels] config の読み込みに失敗しました: ' + e);
  }
  config = normalize(raw);
  return config;
}

function findLabel(cfg, labelId) {
  for (var i = 0; i < cfg.labels.length; i++) if (cfg.labels[i].id === labelId) return cfg.labels[i];
  return null;
}

function findOption(label, optionId) {
  if (!label) return null;
  for (var i = 0; i < label.options.length; i++) if (label.options[i].id === optionId) return label.options[i];
  return null;
}

/** 見本（既定ではない。編集画面の「見本を足す」で入る）。名前は表示言語で作る */
function sampleLabel() {
  return {
    id: newId('l'),
    name: t('labels.sample.name'),
    options: [
      { id: newId('o'), name: t('labels.sample.unwatched'), color: '#6b7280', icon: '○' },
      { id: newId('o'), name: t('labels.sample.inProgress'), color: '#d97706', icon: '◐' },
      { id: newId('o'), name: t('labels.sample.watched'), color: '#16a34a', icon: '●' },
    ],
  };
}

/**
 * 編集画面から来た定義を確かめる。合わない所は errors に { label, option?, code } で返す（label / option は位置）。
 * 名前に " を使えないのは、検索欄で値を "…" で囲むため。ラベル名に / を使えないのは、検索の「ラベル/選択肢」の区切りのため
 */
function validate(input) {
  var errors = [];
  var labels = input && Array.isArray(input.labels) ? input.labels : [];
  if (labels.length > MAX_LABELS) errors.push({ label: MAX_LABELS, code: 'tooManyLabels' });
  var seenL = {};
  var out = { labels: [] };
  labels.slice(0, MAX_LABELS).forEach(function (l, li) {
    l = l || {};
    var name = cleanName(l.name);
    if (!name) errors.push({ label: li, code: 'labelNameEmpty' });
    else if (name.length > NAME_MAX) errors.push({ label: li, code: 'nameTooLong' });
    else if (/["/]/.test(name)) errors.push({ label: li, code: 'labelNameChars' });
    else if (seenL[name.toLowerCase()]) errors.push({ label: li, code: 'labelNameDup' });
    seenL[name.toLowerCase()] = true;
    var options = Array.isArray(l.options) ? l.options : [];
    if (options.length === 0) errors.push({ label: li, code: 'noOptions' });
    if (options.length > MAX_OPTIONS) errors.push({ label: li, code: 'tooManyOptions' });
    var seenO = {};
    var outOptions = [];
    options.slice(0, MAX_OPTIONS).forEach(function (o, oi) {
      o = o || {};
      var oname = cleanName(o.name);
      if (!oname) errors.push({ label: li, option: oi, code: 'optionNameEmpty' });
      else if (oname.length > NAME_MAX) errors.push({ label: li, option: oi, code: 'nameTooLong' });
      else if (/"/.test(oname)) errors.push({ label: li, option: oi, code: 'optionNameChars' });
      else if (seenO[oname.toLowerCase()]) errors.push({ label: li, option: oi, code: 'optionNameDup' });
      seenO[oname.toLowerCase()] = true;
      outOptions.push({
        id: validId(o.id) && !outOptions.some(function (x) { return x.id === o.id; }) ? o.id : newId('o'),
        name: oname,
        color: validColor(o.color) ? o.color.toLowerCase() : '#6b7280',
        icon: cleanIcon(o.icon),
      });
    });
    out.labels.push({
      id: validId(l.id) && !out.labels.some(function (x) { return x.id === l.id; }) ? l.id : newId('l'),
      name: name,
      options: outOptions,
    });
  });
  return { errors: errors, config: out };
}

// ── 1 本ごとの値 ────────────────────────────────────────────────────────

function readSel(mediaId) {
  var raw = app.metadata.get(mediaId, KEY_SEL);
  if (!raw) return {};
  try {
    var v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch (e) {
    return {};
  }
}

/** 今の定義に残っている組だけを、定義の順で返す */
function resolvedSel(cfg, sel) {
  var out = [];
  cfg.labels.forEach(function (l) {
    var o = findOption(l, sel[l.id]);
    if (o) out.push({ label: l, option: o });
  });
  return out;
}

/** 検索用の値（選択肢の名前と「ラベル/選択肢」） */
function searchValues(pairs) {
  var out = [];
  pairs.forEach(function (p) {
    [p.option.name, p.label.name + '/' + p.option.name].forEach(function (v) {
      if (out.indexOf(v) < 0) out.push(v);
    });
  });
  return out;
}

/** _sel を今の定義で掃除して、_labels と一緒に書く。何も残らなければ行ごと消す */
function writeSel(mediaId, sel) {
  var cfg = loadConfig();
  var pairs = resolvedSel(cfg, sel);
  if (pairs.length === 0) {
    app.metadata.remove(mediaId, KEY_SEL);
    app.metadata.remove(mediaId, KEY_SEARCH);
    return;
  }
  var clean = {};
  pairs.forEach(function (p) { clean[p.label.id] = p.option.id; });
  app.metadata.set(mediaId, KEY_SEL, JSON.stringify(clean));
  app.metadata.set(mediaId, KEY_SEARCH, JSON.stringify(searchValues(pairs)));
}

/** optionId が null なら外す */
function setValue(mediaId, labelId, optionId) {
  if (!mediaId) return false;
  var cfg = loadConfig();
  var label = findLabel(cfg, labelId);
  if (!label) return false;
  if (optionId !== null && !findOption(label, optionId)) return false;
  var sel = readSel(mediaId);
  if (optionId === null) delete sel[labelId];
  else sel[labelId] = optionId;
  writeSel(mediaId, sel);
  if (mediaId === currentMediaId) renderOverlay();
  return true;
}

// ── 検索 ────────────────────────────────────────────────────────────────

/** 検索欄に書く形。空白を含む値は "…" で囲む（本体の検索は " の中の空白で区切らない） */
function queryFor(value) {
  return /\s/.test(value) ? 'label:"' + value + '"' : 'label:' + value;
}

/** その値を持つメディアの ID をすべて集める（書き換える前に集めきる。書き換えながら頁を送ると取りこぼすため） */
function collectIds(value) {
  var ids = [];
  var offset = 0;
  for (;;) {
    var r = app.media.query({ query: queryFor(value), limit: QUERY_PAGE, offset: offset, includeAbsent: true });
    var items = (r && r.items) || [];
    items.forEach(function (m) { ids.push(m.media_id); });
    if (items.length < QUERY_PAGE) break;
    offset += items.length;
  }
  return ids;
}

function registerSuggestions() {
  var cfg = loadConfig();
  var count = {};
  cfg.labels.forEach(function (l) {
    l.options.forEach(function (o) { count[o.name.toLowerCase()] = (count[o.name.toLowerCase()] || 0) + 1; });
  });
  var items = [];
  cfg.labels.forEach(function (l) {
    l.options.forEach(function (o) {
      // 別のラベルに同じ名前があれば「ラベル/選択肢」で出す（名前だけだと両方に当たる）
      var value = count[o.name.toLowerCase()] > 1 ? l.name + '/' + o.name : o.name;
      items.push({ value: queryFor(value), label: (o.icon ? o.icon + ' ' : '') + o.name, sublabel: l.name });
    });
  });
  app.search.registerSuggestions('label', t('labels.searchFilters.label.label'), items);
}

// ── 右クリックのメニュー ────────────────────────────────────────────────

function optionText(o) {
  return (o.icon ? o.icon + ' ' : '') + o.name;
}

// トップレベルの項目は登録した順に並ぶ（sortOrder はグループの中だけで効く。context_menu.rs の assemble_ext_items）。
// 同じ actionHook で登録し直すと位置はそのままなので、起動のときに 10 個の枠を全部（使わない枠は隠して）登録してから
// 「ラベルを編集…」を登録する。こうすると、あとから足したラベルも「ラベルを編集…」より上に出る
function registerMenus() {
  var cfg = loadConfig();
  for (var i = 0; i < MAX_LABELS; i++) {
    var l = cfg.labels[i];
    var hook = EXT_ID + ':menu:' + i;
    if (!l || l.options.length === 0) {
      app.ui.addContextMenuItem({
        label: '-',
        actionHook: hook,
        mediaType: HIDDEN_MEDIA_TYPE,
        children: [{ label: '-', actionHook: EXT_ID + ':clear:' + i }],
      });
      continue;
    }
    var children = l.options.map(function (o, j) {
      return { label: optionText(o), actionHook: EXT_ID + ':pick:' + i + ':' + j, sortOrder: j };
    });
    children.push({ label: t('labels.menu.clear'), actionHook: EXT_ID + ':clear:' + i, sortOrder: 100 });
    app.ui.addContextMenuItem({ label: l.name, actionHook: hook, children: children });
  }
  app.ui.addContextMenuItem({ label: t('labels.menu.edit'), actionHook: EXT_ID + ':edit' });
}

function openEditor() {
  app.ui.showModal({ page: 'editor', title: t('labels.editor.title'), width: 760, height: 600 });
}

// 枠ごとの Hook（起動のときにしか登録できないので、ここで全部登録する。説明は先頭）
for (var li = 0; li < MAX_LABELS; li++) {
  (function (i) {
    for (var oj = 0; oj < MAX_OPTIONS; oj++) {
      (function (j) {
        app.hooks.register(EXT_ID + ':pick:' + i + ':' + j, function (payload) {
          var l = loadConfig().labels[i];
          var o = l && l.options[j];
          if (!o || !payload || !payload.mediaId) return;
          setValue(payload.mediaId, l.id, o.id);
        });
      })(oj);
    }
    app.hooks.register(EXT_ID + ':clear:' + i, function (payload) {
      var l = loadConfig().labels[i];
      if (!l || !payload || !payload.mediaId) return;
      setValue(payload.mediaId, l.id, null);
    });
  })(li);
}

app.hooks.register(EXT_ID + ':edit', function () {
  openEditor();
});

// ── バッジ（右パネルのプレビュー・ビューアーの隅） ──────────────────────

/** 背景色に合わせて読みやすい文字の色 */
function textColorOn(hex) {
  var r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#111' : '#fff';
}

function renderOverlay() {
  if (!currentMediaId || (currentSource === 'viewer' && app.settings.get('show_in_viewer') === false)) {
    app.ui.clearPreviewOverlay();
    return;
  }
  var pairs = resolvedSel(loadConfig(), readSel(currentMediaId));
  if (pairs.length === 0) {
    app.ui.clearPreviewOverlay();
    return;
  }
  var chips = pairs.map(function (p) {
    return '<span class="lb-chip" title="' + esc(p.label.name) + '" style="background:' + p.option.color +
      ';color:' + textColorOn(p.option.color) + '">' + esc(optionText(p.option)) + '</span>';
  }).join('');
  app.ui.setPreviewOverlay({
    position: app.settings.get('position') || 'top-left',
    html: '<style>' +
      '.lb-bar{display:flex;flex-wrap:wrap;gap:4px;max-width:240px;}' +
      '.lb-chip{padding:2px 7px;border-radius:9px;font-size:11px;line-height:1.5;white-space:nowrap;' +
        'box-shadow:0 1px 3px rgba(0,0,0,.35);}' +
      '</style><div class="lb-bar">' + chips + '</div>',
  });
}

app.hooks.register('media-focused', function (payload) {
  currentMediaId = (payload && payload.mediaId) || null;
  currentSource = (payload && payload.source) || 'panel';
  renderOverlay();
});

// ── 右パネル（付ける・外す・編集画面を開く） ────────────────────────────

app.hooks.register('metadata-panel', function (payload) {
  var mediaId = payload && payload.mediaId;
  if (!mediaId) return null;
  var cfg = loadConfig();
  var sel = readSel(mediaId);
  var rows = cfg.labels.filter(function (l) { return l.options.length > 0; }).map(function (l) {
    var buttons = l.options.map(function (o) {
      var on = sel[l.id] === o.id;
      var style = on ? ' style="background:' + o.color + ';border-color:' + o.color + ';color:' + textColorOn(o.color) + '"' : '';
      return '<button type="button" class="lb-opt' + (on ? ' lb-opt--on' : '') + '"' + style +
        ' data-action="pick:' + l.id + ':' + o.id + '" title="' + esc(on ? t('labels.panel.clickToClear') : o.name) + '">' +
        esc(optionText(o)) + '</button>';
    }).join('');
    return '<div class="lb-row"><div class="lb-name">' + esc(l.name) + '</div><div class="lb-opts">' + buttons + '</div></div>';
  }).join('');
  var body = rows ||
    '<p class="lb-empty">' + esc(t('labels.panel.empty')) + '</p>';
  var html = '<style>' +
    '.lb-row{margin:0 0 8px;}' +
    '.lb-name{font-size:11px;color:var(--skin-text-secondary);margin:0 0 3px;}' +
    '.lb-opts{display:flex;flex-wrap:wrap;gap:4px;}' +
    '.lb-opt{padding:2px 8px;border:1px solid var(--skin-border);border-radius:10px;background:transparent;' +
      'color:var(--skin-text-primary);font-size:12px;line-height:1.5;cursor:pointer;}' +
    '.lb-opt:hover{border-color:var(--skin-accent);}' +
    '.lb-empty{margin:0 0 6px;font-size:12px;color:var(--skin-text-secondary);}' +
    '.lb-edit{padding:2px 8px;border:none;background:transparent;color:var(--skin-accent);font-size:12px;cursor:pointer;}' +
    '</style>' + body +
    '<button type="button" class="lb-edit" data-action="edit">' + esc(t(rows ? 'labels.panel.edit' : 'labels.panel.create')) + '</button>';
  return { html: html };
});

app.hooks.register('preview-action', function (payload) {
  if (!payload || payload.extensionId !== EXT_ID) return;
  var action = String(payload.action || '');
  if (action === 'edit') {
    openEditor();
    return;
  }
  var m = /^pick:([A-Za-z0-9_-]+):([A-Za-z0-9_-]+)$/.exec(action);
  var mediaId = payload.mediaId || currentMediaId;
  if (!m || !mediaId) return;
  // 付いている選択肢をもう一度押したら外す
  var on = readSel(mediaId)[m[1]] === m[2];
  setValue(mediaId, m[1], on ? null : m[2]);
});

// ── 定義の保存（編集画面から） ──────────────────────────────────────────

/**
 * 定義を入れ替える。消した・名前を変えたラベルと選択肢が付いているメディアは、_sel と _labels を作り直す。
 * dryRun なら保存せず、値が外れるメディアの数（removing）と書き直すメディアの数（affected）だけ返す
 */
function saveConfig(input, dryRun) {
  var v = validate(input);
  if (v.errors.length > 0) return { ok: false, errors: v.errors };
  var next = v.config;
  var prev = loadConfig();
  var affected = {};
  var removing = {};
  prev.labels.forEach(function (l) {
    var nl = findLabel(next, l.id);
    l.options.forEach(function (o) {
      var no = findOption(nl, o.id);
      var gone = !no;
      var renamed = !gone && (no.name !== o.name || nl.name !== l.name);
      if (!gone && !renamed) return;
      collectIds(l.name + '/' + o.name).forEach(function (id) {
        affected[id] = true;
        if (gone) removing[id] = true;
      });
    });
  });
  var affectedIds = Object.keys(affected);
  var result = { ok: true, affected: affectedIds.length, removing: Object.keys(removing).length };
  if (dryRun) return result;

  app.storage.set(STORAGE_CONFIG, JSON.stringify(next));
  config = normalize(next);
  affectedIds.forEach(function (id) { writeSel(id, readSel(id)); });
  registerMenus();
  registerSuggestions();
  renderOverlay();
  result.config = config;
  return result;
}

app.ext.provide('labels.getConfig', function () {
  return { config: loadConfig(), limits: { labels: MAX_LABELS, options: MAX_OPTIONS, name: NAME_MAX, icon: ICON_MAX }, sample: sampleLabel() };
});

app.ext.provide('labels.saveConfig', function (params) {
  return saveConfig(params && params.config, !!(params && params.dryRun));
});

/** そのメディアに付いている値: [{ labelId, label, optionId, option }] */
app.ext.provide('labels.get', function (params) {
  var mediaId = params && params.mediaId;
  if (!mediaId) throw new Error('mediaId が必要です');
  return resolvedSel(loadConfig(), readSel(mediaId)).map(function (p) {
    return { labelId: p.label.id, label: p.label.name, optionId: p.option.id, option: p.option.name };
  });
});

/** 付ける（optionId が null なら外す）。mediaIds で何本でも。付けられた数を返す */
app.ext.provide('labels.set', function (params) {
  params = params || {};
  var ids = Array.isArray(params.mediaIds) ? params.mediaIds : (params.mediaId ? [params.mediaId] : []);
  var optionId = params.optionId === undefined ? null : params.optionId;
  var done = 0;
  ids.forEach(function (id) { if (setValue(id, params.labelId, optionId)) done++; });
  return { done: done };
});

// ── 起動・言語・設定 ────────────────────────────────────────────────────

app.hooks.register('app-started', function () {
  registerMenus();
  registerSuggestions();
});

// 「外す」「ラベルを編集…」の文言と検索の見出しを訳し直す
app.hooks.register('locale-changed', function () {
  registerMenus();
  registerSuggestions();
});

app.settings.onChange(function () {
  renderOverlay();
});
