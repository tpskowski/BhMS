import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CostTrackingDashboard } from "./CostTrackingPage";
import type { CollectionEntry } from "../types";

afterEach(cleanup);
const stamp = "2026-10-08T12:00:00.000Z";
const model: CollectionEntry = { id: "one", name: "Infantry", category: "miniature", ownership: "owned", hobbyStatus: "painted", quantity: 20, paid: 50, msrp: 60, acquiredAt: "2026-02-01", createdAt: stamp, updatedAt: stamp };

describe("cost dashboard", () => {
  it("filters every chart and handles unknown dates separately", () => {
    render(<CostTrackingDashboard entries={[model, { ...model, id: "sold", paid: 10, msrp: undefined, ownership: "sold", acquiredAt: undefined }]} />);
    const totals = () => within(screen.getByRole("region", { name: "Cost summary" }));
    expect(totals().getByText("$50.00")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Paid vs MSRP" })).toHaveTextContent("$60.00");
    fireEvent.change(screen.getByLabelText("Cost tracking scope"), { target: { value: "purchases" } });
    expect(totals().getByText("2 records with costs")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Spending by year" })).toHaveTextContent("Undated paid amounts: $10.00 across 1 record.");
    fireEvent.change(screen.getByLabelText("Cost tracking year"), { target: { value: "2026" } });
    expect(screen.getByRole("region", { name: "Spending by month" })).toHaveTextContent("Feb 2026$50.00");
    expect(totals().getByText("1 record with costs")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Cost tracking category"), { target: { value: "supply" } });
    expect(screen.getByText("No purchase records match this view.")).toBeInTheDocument();
  });

  it("handles missing and zero costs without invalid chart widths", () => {
    const { container, rerender } = render(<CostTrackingDashboard entries={[{ ...model, paid: undefined, msrp: undefined }]} />);
    expect(screen.getByText(/No paid amounts recorded yet/)).toBeInTheDocument();
    rerender(<CostTrackingDashboard entries={[{ ...model, paid: 0, msrp: 0 }]} />);
    expect(screen.queryByText(/No paid amounts recorded yet/)).not.toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
    expect(container.querySelector(".cost-bar-track i")).toHaveStyle({ width: "0%" });
  });
});
