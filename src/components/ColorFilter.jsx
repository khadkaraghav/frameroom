import React, { useEffect, useState } from 'react';
import { COLOR_SWATCHES } from '../../shared/color.js';

// Pick a target color, then how close a shade counts (distance) and how much of the frame it must cover (proportion).
export default function ColorFilter({ color, dist, prop, onChange, onClear }) {
  const [hex, setHex] = useState(color ? '#' + color : '#44678d');
  const [d, setD] = useState(Number(dist) || 25);
  const [p, setP] = useState(Number(prop) || 8);

  useEffect(() => {
    if (color) setHex('#' + color);
    setD(Number(dist) || 25);
    setP(Number(prop) || 8);
  }, [color, dist, prop]);

  const apply = (next = {}) => onChange({ color: (next.hex ?? hex).replace('#', ''), dist: next.d ?? d, prop: next.p ?? p });

  return (
    <div className="color-filter">
      <div className="swatches">
        {Object.entries(COLOR_SWATCHES).map(([name, value]) => (
          <button
            key={name}
            className={'swatch' + (color && '#' + color === value ? ' on' : '')}
            style={{ background: value }}
            title={name}
            aria-label={name}
            onClick={() => {
              setHex(value);
              apply({ hex: value });
            }}
          />
        ))}
        <label className="swatch swatch-custom" title="Custom color">
          <input
            type="color"
            value={hex}
            onChange={(e) => setHex(e.target.value)}
            onBlur={() => apply()}
            aria-label="Custom color"
          />
        </label>
      </div>
      {color && (
        <div className="color-sliders">
          <div className="color-current">
            <span className="dot" style={{ background: '#' + color }} /> #{color}
            <button className="link-quiet small" onClick={onClear}>
              Clear
            </button>
          </div>
          <label className="slider">
            <span>
              Distance from color <b>{d}</b>
            </span>
            <input type="range" min="4" max="60" value={d} onChange={(e) => setD(Number(e.target.value))} onPointerUp={() => apply()} onKeyUp={() => apply()} />
            <small className="muted">Raise it to include nearby shades.</small>
          </label>
          <label className="slider">
            <span>
              Proportion of shot <b>{p}%</b>
            </span>
            <input type="range" min="1" max="60" value={p} onChange={(e) => setP(Number(e.target.value))} onPointerUp={() => apply()} onKeyUp={() => apply()} />
            <small className="muted">The color must cover at least this much of the frame.</small>
          </label>
        </div>
      )}
    </div>
  );
}
