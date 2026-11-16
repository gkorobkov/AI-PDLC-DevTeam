import React from 'react';

export default function EmojiIcon({ icon, className = '' }) {
  return icon ? <span className={`emoji-icon ${className}`} aria-hidden="true">{icon}</span> : null;
}
