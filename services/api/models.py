"""Pydantic models shared across routers."""

from pydantic import BaseModel, Field, model_validator
from typing import Annotated, Literal, Optional


# ── Room ──────────────────────────────────────────────────────────────

class DoorIn(BaseModel):
    wall: str = "south"
    center_x: float = 1.0
    center_y: float = 0.0
    width: float = 0.9


class WindowIn(BaseModel):
    wall: str = "north"
    center_x: float = 2.1
    center_y: float = 3.5
    width: float = 1.2


class ObstacleIn(BaseModel):
    x_m: float = Field(ge=0, allow_inf_nan=False)
    y_m: float = Field(ge=0, allow_inf_nan=False)
    width_m: float = Field(gt=0, allow_inf_nan=False)
    depth_m: float = Field(gt=0, allow_inf_nan=False)


Surface = Literal["floor", "north", "south", "east", "west"]


class CapturedFurnitureIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    type: Literal["bed", "wardrobe", "desk", "table", "chair", "shelf", "drawer", "sofa"]
    width_m: float = Field(gt=0, le=6, allow_inf_nan=False)
    depth_m: float = Field(gt=0, le=6, allow_inf_nan=False)
    height_m: float = Field(gt=0, le=4, allow_inf_nan=False)
    x_m: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    y_m: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    rotation_deg: Literal[0, 90] = 0

    @model_validator(mode="after")
    def check_position(self):
        if (self.x_m is None) != (self.y_m is None):
            raise ValueError("Provide both furniture coordinates")
        return self


class CaptureIn(BaseModel):
    height_m: float = Field(ge=1.5, le=8, allow_inf_nan=False)
    surfaces: dict[Surface, Annotated[str, Field(min_length=20, max_length=350_000)]] = Field(
        default_factory=dict, max_length=5
    )
    furniture: list[CapturedFurnitureIn] = Field(default_factory=list, max_length=30)

    @model_validator(mode="after")
    def check_capture(self):
        if not self.surfaces and not self.furniture:
            raise ValueError("Provide a detected surface or a furniture item")
        return self


class HomeCreate(BaseModel):
    name: Annotated[str, Field(min_length=1, max_length=80)]
    bhk: Literal[1, 2, 3]


class HomeSlotCreate(BaseModel):
    name: Annotated[str, Field(min_length=1, max_length=80)]


class HomeSlotOut(BaseModel):
    id: str
    name: str
    room_id: str | None
    length_m: float | None
    width_m: float | None
    captured: bool = False


class HomeOut(BaseModel):
    id: str
    name: str
    bhk: int
    rooms: list[HomeSlotOut]


class RoomCreate(BaseModel):
    name: str = "My Room"
    length_m: float = Field(gt=0, description="Room length in meters (X axis)")
    width_m: float = Field(gt=0, description="Room width in meters (Y axis)")
    doors: list[DoorIn] = []
    windows: list[WindowIn] = []
    obstacles: list[ObstacleIn] = Field(default_factory=list, max_length=50)
    home_id: str | None = None
    slot_id: str | None = None
    capture: CaptureIn | None = None

    @model_validator(mode="after")
    def check_home_room(self):
        if (self.home_id is None) != (self.slot_id is None):
            raise ValueError("Select both a home and a room slot")
        return self


class RoomOut(BaseModel):
    id: str
    name: str
    unit: str
    length_m: float
    width_m: float
    floor: list[list[float]]
    doors: list[dict]
    windows: list[dict]
    obstacles: list[dict]
    home_id: str | None = None
    height_m: float = 2.6
    captured_surfaces: list[Surface] = Field(default_factory=list)


# ── Furniture ─────────────────────────────────────────────────────────

class FurnitureCreate(BaseModel):
    name: str
    type: str = Field(description="bed, wardrobe, desk, table, chair, shelf")
    width_m: float = Field(gt=0)
    depth_m: float = Field(gt=0)
    height_m: float = Field(gt=0)
    rotations: list[int] = [0, 90]


class FurnitureUpdate(BaseModel):
    x_m: Optional[float] = None
    y_m: Optional[float] = None
    rotation_deg: Optional[float] = None
    name: Optional[str] = None
    type: Optional[str] = None
    width_m: Optional[float] = None
    depth_m: Optional[float] = None
    height_m: Optional[float] = None


class FurnitureOut(BaseModel):
    id: str
    room_id: str
    name: str
    type: str
    width_m: float
    depth_m: float
    height_m: float
    rotations: list[int]
    x_m: Optional[float] = None
    y_m: Optional[float] = None
    rotation_deg: float = 0


# ── Optimizer ─────────────────────────────────────────────────────────

class Preference(BaseModel):
    wardrobe_corner: Optional[Literal["ne", "nw", "se", "sw", "any_wall"]] = None   # "ne", "nw", "se", "sw", "any_wall"
    bed_not_door: bool = False
    desk_near_window: bool = False
    keep_walkway: bool = True


class OptimizeRequest(BaseModel):
    furniture_ids: list[str] = []
    preferences: Preference = Preference()
    fixed_furniture_ids: list[str] = []
    algorithm: Literal["baseline", "multi_grid", "genetic"] | None = None
    profile: Literal["student", "accessibility", "work_from_home", "maximum_space", "custom"] = "student"
    custom_weights: dict[str, float] | None = None
    clearance_m: float = Field(default=.60, ge=.25, le=1.8)
    zone_depths: dict[str, Annotated[float, Field(ge=.1, le=2.5)]] | None = None
    seed: int = Field(default=42, ge=0, le=4294967295)
    budget: int | None = Field(default=None, ge=1, le=2000)


class Placement(BaseModel):
    furniture_id: str
    x_m: float
    y_m: float
    rotation_deg: float


class LayoutOut(BaseModel):
    id: str
    score: float
    placements: list[Placement]
    checklist: dict
    analysis: dict | None = None
    search: dict | None = None
