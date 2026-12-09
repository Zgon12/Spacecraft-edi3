import { Link, NavLink } from "react-router-dom";
import type { Room } from "../api";

export default function RoomHeader({ room }: { room: Room | null }) {
  return (
    <header className="room-header">
      <Link to={room?.home_id ? "/home/" + room.home_id : "/"} className="back-link">{room?.home_id ? "Back to home project" : "All rooms"}</Link>
      <div className="room-heading">
        <h1>{room?.name ?? "Room workspace"}</h1>
        {room && <p className="measure">{room.length_m} × {room.width_m} m <span>·</span> {(room.length_m * room.width_m).toFixed(1)} m²</p>}
      </div>
      {room && <nav className="room-tabs" aria-label="Room workspace">
        {([["furniture", "Furniture"], ["plan", "Floor plan"], ["optimize", "Optimization"], ["3d", "3D view"]] as const)
          .map(([route, label]) => <NavLink key={route} to={"/room/" + room.id + "/" + route}>{label}</NavLink>)}
      </nav>}
    </header>
  );
}
