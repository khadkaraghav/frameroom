import React, { useEffect, useMemo, useState } from 'react';
import { buildPrompt, promptInputFromShot } from '../../shared/prompt.js';
import { api } from '../api.js';
import { useApp } from '../context.jsx';
import { CloseIcon, CopyIcon } from './Icons.jsx';

export async function copyText(text, toast, what = 'Prompt') {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied`);
    return true;
  } catch {
    toast('Could not reach the clipboard. Select the text and copy it yourself.', { tone: 'error' });
    return false;
  }
}

// Numbered prompts for a list of shots (deck order or selection order); deck captions become notes.
export async function copyPromptsFor(shots, mode, toast) {
  const res = await api.post('/api/prompts', { shotIds: shots.map((s) => s.id), mode });
  const byId = new Map(res.map((r) => [r.id, r.prompt]));
  const text = shots
    .filter((s) => byId.has(s.id))
    .map((s, i) => `${i + 1}. ${byId.get(s.id)}${s.caption ? `\n   Note: ${s.caption}` : ''}`)
    .join('\n\n');
  return copyText(text, toast, `${byId.size} prompt${byId.size === 1 ? '' : 's'}`);
}

// Editable prompt for one shot, with Full shot / Look only modes.
export default function PromptPanel({ shot, onClose }) {
  const { toast } = useApp();
  const [mode, setMode] = useState('full');
  const generated = useMemo(() => buildPrompt(promptInputFromShot(shot), mode), [shot, mode]);
  const [text, setText] = useState(generated);
  useEffect(() => setText(generated), [generated]);

  return (
    <div className="prompt-panel">
      <div className="prompt-head">
        <span className="label">Prompt for Higgsfield</span>
        <div className="row-gap">
          <div className="seg" role="group" aria-label="Prompt type">
            <button className={mode === 'full' ? 'on' : ''} onClick={() => setMode('full')} title="Describe this frame: subject, setting, camera, light and colour">
              Full shot
            </button>
            <button className={mode === 'look' ? 'on' : ''} onClick={() => setMode('look')} title="Only the camera, light, colour and film look, for your own subject">
              Look only
            </button>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close prompt">
            <CloseIcon size={15} />
          </button>
        </div>
      </div>
      <textarea className="input prompt-text" rows={6} value={text} onChange={(e) => setText(e.target.value)} aria-label="Prompt text" />
      <div className="row-gap wrap">
        <button className="btn btn-primary" onClick={() => copyText(text, toast)}>
          <CopyIcon size={16} /> Copy prompt
        </button>
        {text !== generated && (
          <button className="link-quiet small" onClick={() => setText(generated)}>
            Reset
          </button>
        )}
        <span className="muted small">
          {mode === 'look' ? 'Replace [your subject] with your own scene, e.g. "a bride walking down a staircase".' : 'Edit freely before copying.'}
        </span>
      </div>
    </div>
  );
}
