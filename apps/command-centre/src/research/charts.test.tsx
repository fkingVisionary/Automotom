import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BarChart, LineChart } from "./charts.js";
import { COUNT_RESOLUTION, formatCount, formatReturn, RETURN_RESOLUTION } from "./format.js";

// The charts by themselves: what their axes say, and how their figures are
// named. An axis label must name the value at its line, and no two may be
// the same, whatever the data.

const TEXT = {
  title: "A chart",
  summary: "What the chart shows.",
  yTitle: "values",
  xTitle: "days",
};

/** The vertical axis's labels, from the bottom up. */
function yLabels(container: HTMLElement): string[] {
  return Array.from(
    container.querySelectorAll('text.chart__tick[text-anchor="end"]'),
    (label) => label.textContent,
  );
}

/** The horizontal axis's labels, from the left. */
function xLabels(container: HTMLElement): string[] {
  return Array.from(
    container.querySelectorAll('text.chart__tick[text-anchor="middle"]'),
    (label) => label.textContent,
  );
}

function counts(values: readonly number[]): string[] {
  const { container } = render(
    <BarChart
      text={TEXT}
      categories={values.map((_value, index) => `C${String(index)}`)}
      series={[{ label: "Agents", tone: "qualifying", values }]}
      formatY={formatCount}
      resolution={COUNT_RESOLUTION}
    />,
  );
  return yLabels(container);
}

function returns(values: readonly number[]): string[] {
  const { container } = render(
    <LineChart
      text={TEXT}
      points={values.map((_value, index) => index * 10)}
      series={[{ label: "Return", tone: "qualified", values }]}
      formatX={formatCount}
      formatY={formatReturn}
      resolution={RETURN_RESOLUTION}
    />,
  );
  return yLabels(container);
}

describe("a count axis", () => {
  it.each([
    [
      [0, 0],
      ["0", "1"],
    ],
    [
      [0, 1],
      ["0", "1"],
    ],
    [
      [1, 2],
      ["0", "1", "2"],
    ],
    [
      [3, 9],
      ["0", "5", "10"],
    ],
    [
      [10, 4],
      ["0", "5", "10"],
    ],
    [
      [181, 20],
      ["0", "50", "100", "150", "200"],
    ],
  ])("labels %j in whole numbers, each at its own line", (values, labels) => {
    expect(counts(values)).toEqual(labels);
  });

  it("never repeats a label, whatever the largest count", () => {
    for (let largest = 0; largest <= 60; largest += 1) {
      const labels = counts([0, largest]);
      expect(new Set(labels).size, String(largest)).toBe(labels.length);
    }
  });
});

describe("a return axis", () => {
  it.each([
    [
      [0, 0.009],
      ["0.0%", "+0.5%", "+1.0%"],
    ],
    [
      [0, 0.0005],
      ["0.0%", "+0.1%"],
    ],
    [
      [-0.004, 0.002],
      ["-0.4%", "-0.2%", "0.0%", "+0.2%"],
    ],
  ])("labels a small span %j to the tenth of a percent it shows", (values, labels) => {
    expect(returns(values)).toEqual(labels);
  });

  it("never repeats a label, however small the span", () => {
    for (const span of [0.0001, 0.0004, 0.001, 0.003, 0.009, 0.02, 0.07]) {
      const labels = returns([0, span]);
      expect(new Set(labels).size, String(span)).toBe(labels.length);
    }
  });
});

describe("a day axis", () => {
  it("counts whole days, even over a short span", () => {
    const { container } = render(
      <LineChart
        text={TEXT}
        points={[0, 1, 2, 3]}
        series={[{ label: "Return", tone: "qualified", values: [0, 0.01, 0.02, 0.03] }]}
        formatX={formatCount}
        formatY={formatReturn}
        resolution={RETURN_RESOLUTION}
      />,
    );
    expect(xLabels(container)).toEqual(["0", "1", "2", "3"]);
  });
});

describe("a chart's figures", () => {
  it("are a table named after the chart, under a disclosure that says which chart", () => {
    render(
      <BarChart
        text={{ ...TEXT, title: "Agents by state" }}
        categories={["Qualifying", "Qualified"]}
        series={[{ label: "Agents", tone: "qualifying", values: [3, 1] }]}
        formatY={formatCount}
        resolution={COUNT_RESOLUTION}
      />,
    );

    const table = screen.getByRole("table", { name: "Figures: Agents by state" });
    expect(within(table).getAllByRole("row")[1]?.textContent).toBe("Qualifying3");
    // The disclosure reads "Figures" on screen, and names its chart for assistive technology.
    const summary = document.querySelector("summary");
    expect(summary?.textContent).toBe("Figures: Agents by state");
    expect(summary?.querySelector(".visually-hidden")?.textContent).toBe(": Agents by state");
  });
});
