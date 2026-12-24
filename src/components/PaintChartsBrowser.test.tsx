import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PaintChartsBrowser } from "./PaintChartsBrowser";

afterEach(cleanup);
describe("HTML paint charts", () => {
  it("browses every PDF chart without adding paints to inventory", () => {
    render(<PaintChartsBrowser />);
    expect(screen.getByRole("status")).toHaveTextContent("144 paints shown");
    expect(within(screen.getByRole("list", { name: "PRO Acryl swatches" })).getAllByRole("listitem")).toHaveLength(144);
    fireEvent.change(screen.getByLabelText("Choose paint chart"), { target: { value: "all" } });
    expect(screen.getByRole("status")).toHaveTextContent("1,367 paints shown");
    expect(screen.getAllByRole("list")).toHaveLength(9);
    expect(screen.getAllByRole("link", { name: /Source PDF/ })).toHaveLength(9);
  });

  it("combines name, brand, code and type searches, and clears incompatible types on a chart change", () => {
    render(<PaintChartsBrowser />);
    fireEvent.change(screen.getByLabelText("Search paint charts"), { target: { value: "monument bold pyrrole 003" } });
    expect(screen.getByRole("status")).toHaveTextContent("1 paint shown");
    expect(screen.getByText("Bold Pyrrole Red")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear chart search" }));
    fireEvent.change(screen.getByLabelText("Choose paint chart"), { target: { value: "citadel-colour" } });
    fireEvent.change(screen.getByLabelText("Filter chart by paint type"), { target: { value: "Contrast" } });
    expect(screen.getByLabelText("Filter chart by paint type")).toHaveValue("Contrast");
    expect(screen.getByRole("link", { name: /Source PDF/ })).toHaveAttribute("href", expect.stringContaining("#page=22"));
    fireEvent.change(screen.getByLabelText("Choose paint chart"), { target: { value: "metal-color" } });
    expect(screen.getByLabelText("Filter chart by paint type")).toHaveValue("all");
    expect(screen.getByRole("status")).toHaveTextContent("17 paints shown");
    fireEvent.change(screen.getByLabelText("Search paint charts"), { target: { value: "no matching paint" } });
    expect(screen.getByText("No paints match these filters.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset chart filters" }));
    expect(screen.getByRole("status")).toHaveTextContent("17 paints shown");
  });
});
