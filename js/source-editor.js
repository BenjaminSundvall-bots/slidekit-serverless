// Source view. The code editor library is only downloaded the first time this opens.
import { h, openDialog, toast } from './util.js';
import { fs } from './fs.js';

async function createEditor(parent, text, lang) {
  try {
    const cm = await import('../vendor/codemirror.js');
    const langs = { html: cm.html, css: cm.css, json: cm.json };
    const view = new cm.EditorView({
      doc: text,
      parent,
      extensions: [cm.basicSetup, cm.oneDark, langs[lang](), cm.EditorView.lineWrapping],
    });
    return { get: () => view.state.doc.toString(), destroy: () => view.destroy() };
  } catch (e) {
    console.warn('Code editor unavailable, using a plain text box', e);
    const ta = parent.appendChild(h('textarea', { class: 'src-plain', spellcheck: false, value: text }));
    return { get: () => ta.value, destroy: () => ta.remove() };
  }
}

// files: [{ label, path, lang, get?: () => string }]   onSaved(file, text)
export function openSourceEditor(files, onSaved) {
  const holder = h('div', { class: 'src-holder' });
  const select = h('select', { onchange: () => load(files[select.selectedIndex]) },
    files.map((f) => h('option', null, f.label)));
  const save = h('button', { class: 'primary', onclick: apply }, 'Apply');
  let editor = null, current = null;

  async function load(file) {
    current = file;
    editor && editor.destroy();
    holder.textContent = '';
    const text = file.get ? file.get() : await fs.readText(file.path).catch(() => '');
    editor = await createEditor(holder, text, file.lang);
  }

  async function apply() {
    const text = editor.get();
    if (current.lang === 'json') {
      try { JSON.parse(text); } catch (e) { toast('Not valid JSON: ' + e.message, 'error'); return; }
    }
    await onSaved(current, text);
    toast('Applied');
  }

  const { close } = openDialog('Source', h('div', { class: 'src' }, h('div', { class: 'row' }, select, save), holder),
    { wide: true, onClose: () => editor && editor.destroy() });
  load(files[0]);
  return close;
}
