// ラベルの編集画面（モーダルの sandbox iframe の中で動く。T382）。
// 外とのやり取りは wcPage だけ: 読む・保存するは wcPage.call でこの Extension の provides（plugins/main.js）に頼む。
// inline の onclick は CSP で動かないので、イベントは addEventListener（委譲）で付ける。
// 入力のたびに作り直すと打っている欄の位置が飛ぶので、入力は state に写すだけにし、作り直すのは足す・消す・並べ替えのときだけ。

(function () {
  var t = wcPage.t;
  var esc = wcPage.escapeHtml;
  var $ = function (id) { return document.getElementById(id); };

  var state = { labels: [], limits: { labels: 10, options: 10, name: 40, icon: 16 }, sample: null, saving: false, iconOpen: null };

  // 印の候補。記号は選択肢の色で塗られ、絵文字は自分の色で出る。ここに無いものは下の欄に自由に入れられる
  var ICON_SYMBOLS = ['○', '◐', '●', '◎', '△', '▲', '□', '■', '◆', '★', '☆', '✓', '✕', '！', '？'];
  var ICON_EMOJIS = [
    '👀', '▶️', '⏸️', '⏹️', '✅', '❌', '⭐', '❤️', '👍', '👎', '🔥', '📌', '🆕', '🔁', '💤',
    '🎬', '📖', '🎵', '🖼️', '💾', '🗑️', '⚠️', '🟢', '🟡', '🔴', '🔵', '⚪', '⚫',
  ];

  function newId(prefix) {
    return prefix + Date.now().toString(36) + Math.floor(Math.random() * 1e8).toString(36);
  }

  function copyLabels(labels) {
    return (labels || []).map(function (l) {
      return {
        id: l.id,
        name: l.name,
        options: (l.options || []).map(function (o) { return { id: o.id, name: o.name, color: o.color, icon: o.icon }; }),
      };
    });
  }

  function render() {
    var lim = state.limits;
    var html = state.labels.map(function (l, li) {
      var options = l.options.map(function (o, oi) {
        return '<li class="lb-option">' +
          '<button type="button" class="lb-btn lb-icon-btn' + (o.icon ? '' : ' lb-icon-btn--empty') + '" data-act="icon-open" data-l="' + li + '" data-o="' + oi + '"' +
            ' title="' + esc(t('labels.editor.icon')) + '">' + esc(o.icon || t('labels.editor.iconNone')) + '</button>' +
          (isIconOpen(li, oi) ? iconPopover(o, li, oi) : '') +
          '<input type="text" class="lb-input lb-input--option" maxlength="' + lim.name + '" data-field="name" data-l="' + li + '" data-o="' + oi + '"' +
            ' value="' + esc(o.name || '') + '" placeholder="' + esc(t('labels.editor.optionPlaceholder')) + '" />' +
          '<input type="color" class="lb-color" data-field="color" data-l="' + li + '" data-o="' + oi + '" value="' + esc(o.color || '#6b7280') + '" title="' + esc(t('labels.editor.color')) + '" />' +
          '<button type="button" class="lb-btn lb-btn--icon" data-act="option-up" data-l="' + li + '" data-o="' + oi + '"' + (oi === 0 ? ' disabled' : '') + ' title="' + esc(t('labels.editor.up')) + '">↑</button>' +
          '<button type="button" class="lb-btn lb-btn--icon" data-act="option-down" data-l="' + li + '" data-o="' + oi + '"' + (oi === l.options.length - 1 ? ' disabled' : '') + ' title="' + esc(t('labels.editor.down')) + '">↓</button>' +
          '<button type="button" class="lb-btn lb-btn--icon" data-act="option-remove" data-l="' + li + '" data-o="' + oi + '" title="' + esc(t('labels.editor.removeOption')) + '">✕</button>' +
          '</li>';
      }).join('');
      return '<li class="lb-label">' +
        '<div class="lb-label__head">' +
          '<input type="text" class="lb-input lb-input--label" maxlength="' + lim.name + '" data-field="label" data-l="' + li + '"' +
            ' value="' + esc(l.name || '') + '" placeholder="' + esc(t('labels.editor.labelPlaceholder')) + '" />' +
          '<button type="button" class="lb-btn lb-btn--icon" data-act="label-up" data-l="' + li + '"' + (li === 0 ? ' disabled' : '') + ' title="' + esc(t('labels.editor.up')) + '">↑</button>' +
          '<button type="button" class="lb-btn lb-btn--icon" data-act="label-down" data-l="' + li + '"' + (li === state.labels.length - 1 ? ' disabled' : '') + ' title="' + esc(t('labels.editor.down')) + '">↓</button>' +
          '<button type="button" class="lb-btn" data-act="label-remove" data-l="' + li + '">' + esc(t('labels.editor.removeLabel')) + '</button>' +
        '</div>' +
        '<ul class="lb-options">' + options + '</ul>' +
        '<button type="button" class="lb-btn lb-add-option" data-act="option-add" data-l="' + li + '"' +
          (l.options.length >= lim.options ? ' disabled' : '') + '>' +
          esc(l.options.length >= lim.options ? t('labels.editor.optionLimit', { max: lim.options }) : t('labels.editor.addOption')) + '</button>' +
        '</li>';
    }).join('');
    $('lb-labels').innerHTML = html;
    $('lb-none').hidden = state.labels.length > 0;
    var full = state.labels.length >= lim.labels;
    $('lb-add-label').disabled = full;
    $('lb-add-label').textContent = full ? t('labels.editor.labelLimit', { max: lim.labels }) : t('labels.editor.addLabel');
    updateSampleButton();
  }

  function isIconOpen(li, oi) {
    return !!state.iconOpen && state.iconOpen.l === li && state.iconOpen.o === oi;
  }

  function iconChoices(list, current, li, oi) {
    return list.map(function (c) {
      return '<button type="button" class="lb-icon-choice' + (c === current ? ' lb-icon-choice--on' : '') + '" data-act="icon-pick" data-l="' + li + '" data-o="' + oi + '"' +
        ' data-icon="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');
  }

  // 印を選ぶ小窓。記号・絵文字の候補と、自由に入れる欄（Windows は Win + . で絵文字の一覧も出せる）
  function iconPopover(o, li, oi) {
    return '<div class="lb-iconpop" role="dialog" aria-label="' + esc(t('labels.editor.icon')) + '">' +
      '<div class="lb-iconpop__title">' + esc(t('labels.editor.iconSymbols')) + '</div>' +
      '<div class="lb-iconpop__grid">' + iconChoices(ICON_SYMBOLS, o.icon, li, oi) + '</div>' +
      '<div class="lb-iconpop__title">' + esc(t('labels.editor.iconEmojis')) + '</div>' +
      '<div class="lb-iconpop__grid">' + iconChoices(ICON_EMOJIS, o.icon, li, oi) + '</div>' +
      '<div class="lb-iconpop__title">' + esc(t('labels.editor.iconCustom')) + '</div>' +
      '<div class="lb-iconpop__row">' +
        '<input type="text" class="lb-input lb-input--icon" maxlength="' + state.limits.icon + '" data-field="icon" data-l="' + li + '" data-o="' + oi + '"' +
          ' value="' + esc(o.icon || '') + '" placeholder="' + esc(t('labels.editor.iconPlaceholder')) + '" />' +
        '<button type="button" class="lb-btn" data-act="icon-pick" data-l="' + li + '" data-o="' + oi + '" data-icon="">' + esc(t('labels.editor.iconClear')) + '</button>' +
        '<button type="button" class="lb-btn lb-btn--primary" data-act="icon-close">' + esc(t('labels.editor.iconDone')) + '</button>' +
      '</div>' +
      '<div class="lb-iconpop__hint">' + esc(t('labels.editor.iconHint')) + '</div>' +
      '</div>';
  }

  // 小窓だけ閉じる。ほかの欄を押したときに作り直すと、押した欄が消えてフォーカスが外れるため、要素を外すだけにする
  function closeIconPopover() {
    if (!state.iconOpen) return;
    state.iconOpen = null;
    var pop = document.querySelector('.lb-iconpop');
    if (pop) pop.parentNode.removeChild(pop);
  }

  // 見本は、同じ名前のラベルがまだ無いときだけ出す
  function updateSampleButton() {
    var sampleName = state.sample ? state.sample.name : '';
    var full = state.labels.length >= state.limits.labels;
    $('lb-add-sample').hidden = !state.sample || full || state.labels.some(function (l) { return String(l.name).trim() === sampleName; });
  }

  function setMessage(text) {
    $('lb-msg').textContent = text || '';
  }

  function showConfirm(text) {
    $('lb-confirm-text').textContent = text;
    $('lb-confirm').hidden = !text;
    $('lb-actions').hidden = !!text;
  }

  function markErrors(errors) {
    document.querySelectorAll('.lb-input--error').forEach(function (el) { el.classList.remove('lb-input--error'); });
    var lines = [];
    (errors || []).forEach(function (e) {
      var sel = e.option === undefined
        ? '[data-field="label"][data-l="' + e.label + '"]'
        : '[data-field="name"][data-l="' + e.label + '"][data-o="' + e.option + '"]';
      var el = document.querySelector(sel);
      if (el) el.classList.add('lb-input--error');
      var max = e.code === 'tooManyOptions' ? state.limits.options : e.code === 'nameTooLong' ? state.limits.name : state.limits.labels;
      var msg = t('labels.editor.error.' + e.code, { max: max });
      if (lines.indexOf(msg) < 0) lines.push(msg);
    });
    setMessage(lines.join('\n'));
  }

  function move(list, from, to) {
    if (to < 0 || to >= list.length) return;
    var item = list.splice(from, 1)[0];
    list.splice(to, 0, item);
  }

  document.addEventListener('input', function (ev) {
    var el = ev.target;
    var field = el && el.getAttribute && el.getAttribute('data-field');
    if (!field) return;
    var l = state.labels[Number(el.getAttribute('data-l'))];
    if (!l) return;
    if (field === 'label') {
      // 作り直すと日本語の変換中の文字が消えるので、見本のボタンの出し入れだけ直す
      l.name = el.value;
      updateSampleButton();
      return;
    }
    var o = l.options[Number(el.getAttribute('data-o'))];
    if (!o) return;
    o[field] = el.value;
    if (field === 'icon') {
      // 打っている欄は作り直さず、ボタンの表示だけ合わせる（日本語の変換を切らないため）
      var btn = document.querySelector('[data-act="icon-open"][data-l="' + el.getAttribute('data-l') + '"][data-o="' + el.getAttribute('data-o') + '"]');
      if (btn) {
        btn.textContent = el.value.trim() || t('labels.editor.iconNone');
        btn.classList.toggle('lb-icon-btn--empty', !el.value.trim());
      }
    }
  });

  // 小窓の外を押したら閉じる（capture で先に受ける。中の候補や小窓を開くボタンは下の click で扱う）
  document.addEventListener('click', function (ev) {
    if (!state.iconOpen) return;
    var target = ev.target;
    if (target && target.closest && (target.closest('.lb-iconpop') || target.closest('[data-act="icon-open"]'))) return;
    closeIconPopover();
  }, true);

  document.addEventListener('keydown', function (ev) {
    if (!state.iconOpen) return;
    if (ev.key === 'Escape' || (ev.key === 'Enter' && ev.target && ev.target.getAttribute && ev.target.getAttribute('data-field') === 'icon' && !ev.isComposing)) {
      ev.preventDefault();
      ev.stopPropagation();
      var at = state.iconOpen;
      closeIconPopover();
      var btn = document.querySelector('[data-act="icon-open"][data-l="' + at.l + '"][data-o="' + at.o + '"]');
      if (btn) btn.focus();
    }
  }, true);

  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!el || el.disabled) return;
    var li = Number(el.getAttribute('data-l'));
    var oi = Number(el.getAttribute('data-o'));
    var l = state.labels[li];
    var act = el.getAttribute('data-act');
    if (act === 'icon-open' || act === 'icon-pick' || act === 'icon-close') {
      if (act === 'icon-open') {
        state.iconOpen = isIconOpen(li, oi) ? null : { l: li, o: oi };
      } else {
        if (act === 'icon-pick' && l && l.options[oi]) l.options[oi].icon = el.getAttribute('data-icon') || '';
        state.iconOpen = null;
      }
      render();
      if (state.iconOpen) {
        var custom = document.querySelector('.lb-iconpop [data-field="icon"]');
        if (custom) custom.focus();
      } else {
        var back = document.querySelector('[data-act="icon-open"][data-l="' + li + '"][data-o="' + oi + '"]');
        if (back) back.focus();
      }
      return;
    }
    state.iconOpen = null;
    switch (act) {
      case 'label-up': move(state.labels, li, li - 1); break;
      case 'label-down': move(state.labels, li, li + 1); break;
      case 'label-remove': state.labels.splice(li, 1); break;
      case 'option-add':
        if (l && l.options.length < state.limits.options) l.options.push({ id: newId('o'), name: '', color: '#6b7280', icon: '' });
        break;
      case 'option-up': if (l) move(l.options, oi, oi - 1); break;
      case 'option-down': if (l) move(l.options, oi, oi + 1); break;
      case 'option-remove': if (l) l.options.splice(oi, 1); break;
      default: return;
    }
    showConfirm('');
    setMessage('');
    render();
    if (act === 'option-add' && l) {
      var inputs = document.querySelectorAll('[data-field="name"][data-l="' + li + '"]');
      if (inputs.length) inputs[inputs.length - 1].focus();
    }
  });

  $('lb-add-label').addEventListener('click', function () {
    if (state.labels.length >= state.limits.labels) return;
    state.iconOpen = null;
    state.labels.push({ id: newId('l'), name: '', options: [{ id: newId('o'), name: '', color: '#6b7280', icon: '' }] });
    render();
    var inputs = document.querySelectorAll('[data-field="label"]');
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  $('lb-add-sample').addEventListener('click', function () {
    if (!state.sample || state.labels.length >= state.limits.labels) return;
    state.iconOpen = null;
    var s = copyLabels([state.sample])[0];
    // 2 回目以降も ID がかぶらないよう作り直す
    s.id = newId('l');
    s.options.forEach(function (o) { o.id = newId('o'); });
    state.labels.push(s);
    render();
  });

  function save(confirmed) {
    if (state.saving) return;
    state.saving = true;
    setMessage('');
    var cfg = { labels: state.labels };
    var next = false;
    wcPage.call('labels.saveConfig', { config: cfg, dryRun: !confirmed })
      .then(function (r) {
        if (!r || !r.ok) {
          markErrors(r && r.errors);
          return;
        }
        markErrors([]);
        // 消したラベル・選択肢が付いているメディアがあれば、外れる数を見せて確かめる
        if (!confirmed && r.removing > 0) {
          showConfirm(t('labels.editor.confirmRemoving', { count: r.removing }));
          return;
        }
        if (!confirmed) {
          next = true;
          return;
        }
        wcPage.close();
      })
      .catch(function (e) {
        setMessage(t('labels.editor.saveFailed', { error: String(e && e.message ? e.message : e) }));
      })
      .then(function () {
        state.saving = false;
        if (next) save(true);
      });
  }

  $('lb-save').addEventListener('click', function () { save(false); });
  $('lb-confirm-yes').addEventListener('click', function () {
    showConfirm('');
    save(true);
  });
  $('lb-confirm-no').addEventListener('click', function () { showConfirm(''); });
  $('lb-cancel').addEventListener('click', function () { wcPage.close(); });

  document.querySelectorAll('[data-i18n]').forEach(function (el) { el.textContent = t(el.getAttribute('data-i18n')); });

  wcPage.call('labels.getConfig')
    .then(function (r) {
      state.labels = copyLabels(r.config.labels);
      state.limits = r.limits || state.limits;
      state.sample = r.sample || null;
      render();
    })
    .catch(function (e) {
      setMessage(t('labels.editor.loadFailed', { error: String(e && e.message ? e.message : e) }));
    });
})();
