import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import '@testing-library/jest-dom';
import LabelDetailSection from '../../../../src/renderer/components/collection-analytics/LabelDetailSection';

// The chart's bars and axis names are drawn for the two labels below, so a
// click on either can be tested without Recharts' layout
const CHART_NAMES = ['Sub Pop', 'Not On Label'];

jest.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  BarChart: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  Bar: ({
    children,
    onClick,
  }: {
    children?: React.ReactNode;
    onClick?: (entry: { name: string; payload: { name: string } }) => void;
  }) => (
    <div>
      {onClick &&
        CHART_NAMES.map(name => (
          <button
            key={name}
            onClick={() => onClick({ name, payload: { name } })}
          >
            {`bar ${name}`}
          </button>
        ))}
      {children}
    </div>
  ),
  XAxis: () => <div />,
  YAxis: ({ tick }: { tick?: unknown }) => (
    <svg data-testid='label-axis'>
      {React.isValidElement(tick) &&
        CHART_NAMES.map(value =>
          React.cloneElement(
            tick as React.ReactElement<Record<string, unknown>>,
            {
              key: value,
              x: 0,
              y: 0,
              payload: { value },
            }
          )
        )}
    </svg>
  ),
  Text: ({ children }: { children?: React.ReactNode }) => (
    <text>{children}</text>
  ),
  Tooltip: () => <div />,
  Cell: () => <div />,
}));

const labels = {
  labels: [
    {
      name: 'Sub Pop',
      count: 29,
      percentage: 2.4,
      variants: ['Sub Pop', 'Sub Pop Records'],
    },
    { name: 'Not On Label', count: 4, percentage: 0.3, variants: [] },
  ],
  totalLabels: 2,
  totalItems: 1197,
};

describe('LabelDetailSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.location.hash = '#collection-analytics';
  });

  afterEach(() => {
    window.location.hash = '';
  });

  it("clicking a label's bar opens that label's page", async () => {
    render(<LabelDetailSection labels={labels} />);

    await userEvent.click(screen.getByRole('button', { name: 'bar Sub Pop' }));

    expect(localStorage.setItem).toHaveBeenCalledWith(
      'selectedLabel',
      'Sub Pop'
    );
    expect(window.location.hash).toBe('#label?from=collection-analytics');
  });

  it("clicking a label's name on the chart opens that label's page", async () => {
    render(<LabelDetailSection labels={labels} />);

    await userEvent.click(
      within(screen.getByTestId('label-axis')).getByText('Sub Pop')
    );

    expect(localStorage.setItem).toHaveBeenCalledWith(
      'selectedLabel',
      'Sub Pop'
    );
    expect(window.location.hash).toBe('#label?from=collection-analytics');
  });

  it('the names on this chart are not extra keyboard stops: the list has the links', () => {
    render(<LabelDetailSection labels={labels} />);

    expect(
      screen.getAllByRole('link', { name: 'View label details for Sub Pop' })
    ).toHaveLength(1);
  });

  it('"Not On Label" on the chart has no page to open', async () => {
    render(<LabelDetailSection labels={labels} />);

    await userEvent.click(
      screen.getByRole('button', { name: 'bar Not On Label' })
    );
    await userEvent.click(
      within(screen.getByTestId('label-axis')).getByText('Not On Label')
    );

    expect(localStorage.setItem).not.toHaveBeenCalledWith(
      'selectedLabel',
      expect.anything()
    );
    expect(window.location.hash).toBe('#collection-analytics');
  });

  it('links each real label to its page and leaves placeholders as text', () => {
    render(
      <LabelDetailSection
        labels={{
          labels: [
            {
              name: 'Sub Pop',
              count: 29,
              percentage: 2.4,
              variants: ['Sub Pop', 'Sub Pop Records'],
            },
            { name: 'Not On Label', count: 4, percentage: 0.3, variants: [] },
          ],
          totalLabels: 2,
          totalItems: 1197,
        }}
      />
    );

    expect(
      screen.getByRole('link', { name: 'View label details for Sub Pop' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /not on label/i })
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('list')).getByText('Not On Label')
    ).toBeInTheDocument();
  });
});
