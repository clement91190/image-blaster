"""IMAGE-BLASTER × CADBuildr tribute scene.

A full chess set on a wooden table, authored entirely as parametric CADBuildr
Foundation geometry. The pieces are turned (lathed) silhouettes; the board and
table are extrusions. This file is shipped to the browser and run live via
Pyodide — kernel-api meshes it on the fly. No GLB anywhere.

Foundation is Z-up and in millimetres. The viewer converts Z-up -> Y-up.
"""

from cadbuildr.foundation import (
    Assembly,
    Part,
    Sketch,
    Axis,
    Line,
    Point,
    Extrusion,
    Lathe,
    Square,
)

SQUARE = 30.0          # board square size (mm)
BOARD = SQUARE * 8     # full board edge
TILE_H = 4.0           # board tile thickness
RIM = 16.0             # board border width
TABLE_TOP = 6.0        # table-top thickness
TABLE_H = 150.0        # table height (top sits at this Z)
LIGHT = "beige"            # light board tiles
DARK = "dark_brown"        # dark board tiles
PIECE_WHITE = "tan"
PIECE_BLACK = "dark_grey"
WOOD = "brown"
TABLE_COLOR = "reddish_brown"


class TurnedPiece(Part):
    """A chess piece revolved from a (radius, height) silhouette."""

    def __init__(self, profile, color):
        super().__init__()
        s = Sketch(self.xz())
        s.pencil.move_to(*profile[0])
        for point in profile[1:]:
            s.pencil.line_to(*point)
        shape = s.pencil.close()
        top = max(z for _, z in profile)
        axis = Axis(Line(s.origin, Point(s, 0, top)))
        self.add_operation(Lathe(shape, axis))
        self.paint(color)


class Tile(Part):
    """One board square."""

    def __init__(self, color):
        super().__init__()
        s = Sketch(self.xy())
        self.add_operation(Extrusion(Square.from_center_and_side(s.origin, SQUARE), TILE_H))
        self.paint(color)


class Slab(Part):
    """An axis-aligned rectangular slab (board base, table top)."""

    def __init__(self, size, height, color):
        super().__init__()
        s = Sketch(self.xy())
        self.add_operation(Extrusion(Square.from_center_and_side(s.origin, size), height))
        self.paint(color)


class Leg(Part):
    def __init__(self, side, height, color):
        super().__init__()
        s = Sketch(self.xy())
        self.add_operation(Extrusion(Square.from_center_and_side(s.origin, side), height))
        self.paint(color)


# Piece silhouettes as (radius, z) point lists, base at z=0.
PAWN = [(0, 0), (7, 0), (7, 3), (4, 6), (5, 12), (3, 16), (6, 19), (6, 22), (0, 26)]
ROOK = [(0, 0), (8, 0), (8, 3), (5, 6), (5, 26), (8, 28), (8, 34), (5, 34), (5, 30),
        (3, 30), (3, 34), (0, 34)]
BISHOP = [(0, 0), (8, 0), (8, 3), (5, 6), (4, 22), (7, 26), (4, 30), (3, 36), (4, 40),
          (2, 44), (0, 46)]
QUEEN = [(0, 0), (9, 0), (9, 3), (5, 7), (4, 30), (8, 34), (6, 38), (4, 42), (7, 46),
         (3, 50), (0, 54)]
KING = [(0, 0), (9, 0), (9, 3), (5, 7), (4, 32), (8, 36), (6, 40), (4, 44), (5, 50),
        (3, 54), (3, 58), (5, 58), (5, 62), (3, 62), (3, 66), (0, 66)]
# A knight cannot be turned; use a distinct stocky lathed form as a stand-in.
KNIGHT = [(0, 0), (8, 0), (8, 3), (5, 6), (5, 24), (8, 28), (7, 34), (3, 40), (4, 44), (0, 46)]

BACK_RANK = [ROOK, KNIGHT, BISHOP, QUEEN, KING, BISHOP, KNIGHT, ROOK]


def square_center(file_index, rank_index):
    """Center (x, y) of a board square, board centered on origin."""
    return (file_index - 3.5) * SQUARE, (rank_index - 3.5) * SQUARE


class ChessTribute(Assembly):
    def __init__(self):
        super().__init__()
        board_top_z = TABLE_H + TABLE_TOP

        # Table: top slab + four legs.
        top = Slab(BOARD + 120, TABLE_TOP, TABLE_COLOR)
        top.translate([0, 0, TABLE_H])
        self.add_component(top)
        leg_inset = (BOARD + 120) / 2 - 20
        for sx in (-1, 1):
            for sy in (-1, 1):
                leg = Leg(22, TABLE_H, TABLE_COLOR)
                leg.translate([sx * leg_inset, sy * leg_inset, TABLE_H / 2])
                self.add_component(leg)

        # Board base under the tiles.
        base = Slab(BOARD + RIM, TILE_H, WOOD)
        base.translate([0, 0, board_top_z])
        self.add_component(base)

        # 8x8 tiles.
        for file_index in range(8):
            for rank_index in range(8):
                color = LIGHT if (file_index + rank_index) % 2 == 0 else DARK
                tile = Tile(color)
                x, y = square_center(file_index, rank_index)
                tile.translate([x, y, board_top_z + TILE_H])
                self.add_component(tile)

        # Pieces: white on ranks 0-1, black on ranks 6-7.
        piece_z = board_top_z + TILE_H + TILE_H
        for file_index in range(8):
            x, _ = square_center(file_index, 0)
            for rank_index, color in ((0, PIECE_WHITE), (7, PIECE_BLACK)):
                _, y = square_center(file_index, rank_index)
                back = TurnedPiece(BACK_RANK[file_index], color)
                back.translate([x, y, piece_z])
                self.add_component(back)
            for rank_index, color in ((1, PIECE_WHITE), (6, PIECE_BLACK)):
                _, y = square_center(file_index, rank_index)
                pawn = TurnedPiece(PAWN, color)
                pawn.translate([x, y, piece_z])
                self.add_component(pawn)


from cadbuildr.foundation import show  # noqa: E402

show(ChessTribute())
