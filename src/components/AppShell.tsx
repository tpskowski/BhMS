import { useLiveQuery } from "dexie-react-hooks";
import { Archive, BookOpen, ChartNoAxesCombined, Clock3, Library, Palette, Database, LayoutDashboard, Heart, LogOut, Settings2, Menu } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { db } from "../db";
import { useAuth } from "../auth";
import { Sheet } from "./Sheet";
import { ThemeControl } from "./ThemeControl";
import { RecipeProgressProvider } from "./RecipeProgress";

const destinations = {
  overview: ["/", "Overview", LayoutDashboard],
  miniatures: ["/miniatures", "Miniatures", Archive],
  books: ["/books", "Books", Library],
  supplies: ["/supplies", "Supplies", Palette],
  wishlist: ["/wishlist", "Wishlist", Heart],
  recipes: ["/painting", "Recipe book", BookOpen],
  sessions: ["/sessions", "Sessions", Clock3],
  catalog: ["/catalog", "Catalog", Settings2],
  costs: ["/cost-tracking", "Cost Tracking", ChartNoAxesCombined],
  settings: ["/data", "Data & backup", Database],
} as const;
type Destination = keyof typeof destinations;
const groups: [string, Destination[]][] = [
  ["Collection", ["miniatures", "books", "supplies", "wishlist"]],
  ["Painting", ["recipes", "sessions"]],
  ["Manage", ["catalog", "costs", "settings"]],
];
const mobile: Destination[] = ["overview", "miniatures", "recipes", "sessions"];
const more = groups.flatMap(([, items]) => items.filter((key) => !mobile.includes(key)));

export function AppShell() {
  const count = useLiveQuery(() => db.entries.count(), [], 0);
  const wishlist = useLiveQuery(() => db.entries.where("ownership").equals("wishlist").count(), [], 0);
  const { user, logout } = useAuth();
  const [menu, setMenu] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => {
    setMenu(false);
    document.documentElement.scrollTop = 0;
  }, [pathname]);

  function item(key: Destination, short = false) {
    const [to, label, Icon] = destinations[key];
    return <NavLink key={key} to={to} end={to === "/"} aria-label={label} onClick={() => setMenu(false)}>
      <Icon size={short ? 21 : 18} strokeWidth={1.8} aria-hidden="true" />
      <span>{short && key === "recipes" ? "Recipes" : short && key === "miniatures" ? "Minis" : label}</span>
      {key === "wishlist" && <small>{wishlist.toLocaleString()}</small>}
    </NavLink>;
  }

  const account = <div className="sidebar-foot">
    <span className="user-initial" aria-hidden="true">{user.username.slice(0, 1).toUpperCase()}</span>
    <div><strong>{user.username}</strong><span>{count.toLocaleString()} records</span></div>
    <ThemeControl compact />
    <button className="icon-button" type="button" aria-label="Sign out" title="Sign out" onClick={() => void logout()}><LogOut size={16} /></button>
  </div>;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <NavLink to="/" className="brand-lockup" title="Behold My Stuff"><span className="brand-mark" aria-hidden="true">B</span><strong>BhMS</strong></NavLink>
        <nav className="primary-nav" aria-label="Primary navigation">
          {item("overview")}
          {groups.map(([group, items]) => <div className="nav-group" key={group}>
            <h2>{group}</h2>
            {items.map(key => item(key))}
          </div>)}
        </nav>
        {account}
      </aside>
      <main className="main-stage"><RecipeProgressProvider><Outlet /></RecipeProgressProvider></main>
      <nav className="mobile-nav" aria-label="Primary navigation">
        {mobile.map(key => item(key, true))}
        <button type="button" aria-expanded={menu} aria-haspopup="dialog"
          className={menu || more.some(key => pathname.startsWith(destinations[key][0])) ? "active" : ""}
          onClick={() => setMenu(true)}><Menu size={21} />More</button>
      </nav>
      {menu && <Sheet title="More" onClose={() => setMenu(false)}>
        <nav className="primary-nav" aria-label="More destinations">{more.map(key => item(key))}</nav>
        {account}
      </Sheet>}
    </div>
  );
}
