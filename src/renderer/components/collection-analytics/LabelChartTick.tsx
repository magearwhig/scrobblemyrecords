import React from 'react';
import { Text } from 'recharts';

import {
  isPlaceholderLabel,
  labelDisplayName,
} from '../../../shared/utils/labels';
import { openLabel } from '../LabelLink';

/** Props Recharts hands an axis tick, plus the text props it forwards */
interface LabelChartTickProps {
  x?: number;
  y?: number;
  width?: number;
  /** Recharts' tick class: it measures the tick's font size by it */
  className?: string;
  fill?: string;
  fontSize?: number;
  textAnchor?: 'start' | 'middle' | 'end' | 'inherit';
  verticalAnchor?: 'start' | 'middle' | 'end';
  payload?: { value?: string };
  /**
   * Whether the name is a keyboard stop. Off where the same labels are
   * already links in a list beside the chart.
   */
  focusable?: boolean;
}

/**
 * A label's name on a label chart's axis, a link to the label's page (click,
 * or Tab to it and press Enter unless `focusable` is off). Placeholders
 * ("Not On Label") have no page and stay plain text.
 */
const LabelChartTick: React.FC<LabelChartTickProps> = ({
  x,
  y,
  width,
  className,
  fill,
  fontSize,
  textAnchor = 'end',
  verticalAnchor = 'middle',
  payload,
  focusable = true,
}) => {
  const name = payload?.value ?? '';
  const placeholder = isPlaceholderLabel(name);
  const text = (
    <Text
      x={x}
      y={y}
      width={width}
      className={className}
      fill={fill}
      fontSize={fontSize}
      textAnchor={textAnchor}
      verticalAnchor={verticalAnchor}
    >
      {placeholder ? name || 'Not On Label' : labelDisplayName(name)}
    </Text>
  );
  if (placeholder) return text;
  return (
    <g
      className='analytics-chart-label-link'
      onClick={() => openLabel(name)}
      {...(focusable && {
        role: 'link',
        tabIndex: 0,
        'aria-label': `View label details for ${labelDisplayName(name)}`,
        onKeyDown: (event: React.KeyboardEvent) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openLabel(name);
          }
        },
      })}
    >
      {text}
    </g>
  );
};

/** A label bar's click: Recharts passes the bar's entry */
export function openLabelFromBar(entry: unknown): void {
  const bar = entry as { name?: unknown; payload?: { name?: unknown } };
  const name = bar?.payload?.name ?? bar?.name;
  if (typeof name === 'string') openLabel(name);
}

export default LabelChartTick;
