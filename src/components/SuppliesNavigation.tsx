import { NavLink } from "react-router-dom";

export function SuppliesNavigation() {
  return <nav className="supplies-navigation" aria-label="Supplies sections">
    <NavLink to="/supplies" end>General supplies</NavLink>
    <NavLink to="/supplies/paints">Paint library</NavLink>
    <NavLink to="/supplies/charts">Paint charts</NavLink>
  </nav>;
}
