import { describe, expect, it } from 'vitest';
import { render } from '../../src/index.js';
import { cssColor } from '../../src/parser/common/source.js';

describe('gradients', () => {
  it('keeps both stops of a colour pair', () => {
    expect(cssColor('#red/white')).toBe('gradient(/ red white)');
    expect(cssColor('#FFF|9932CC')).toBe('gradient(| #FFF #9932CC)');
    expect(cssColor('#red')).toBe('red');
  });

  it('defines each gradient once and refers to it', () => {
    const svg = render('@startuml\nclass A #red-green\nclass B #red-green\n@enduml');
    const defs = svg.querySelectorAll('linearGradient');
    expect(defs).toHaveLength(1);
    const id = defs[0]!.getAttribute('id');
    expect(svg.querySelectorAll(`rect[fill="url(#${id})"]`)).toHaveLength(2);
    expect(Array.from(defs[0]!.children).map((s) => s.getAttribute('stop-color'))).toEqual(['red', 'green']);
  });
});
