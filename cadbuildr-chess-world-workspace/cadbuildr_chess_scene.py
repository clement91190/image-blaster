from cadbuildr.foundation import *

"""CADBuildr chess/table/chair scene scaffold for Prototype MCP.

This file is intentionally concrete enough to run as a first render, while still
leaving the Prototype subagent room to replace the placeholder chess pieces with
CADBuildr's real chess library.

Known chess source in the CADBuildr monorepo:
  /home/clement/src/monorepo/tsjs/packages/others/data/src/foundation_ex/parts/chess_parts/

The examples define Pawn/Rook/King/etc. as Part subclasses. A Prototype agent
with access to that repo should import/copy those classes, scale them down, and
place them on the board coordinates below before exporting GLBs into site/assets.
"""

SQUARE = 14
BOARD_THICKNESS = 4
TABLE_TOP_W = 150
TABLE_TOP_D = 120
TABLE_TOP_THICKNESS = 8
TABLE_HEIGHT = 72


class BoxPart(Part):
    def __init__(self, name, size, loc, color):
        super().__init__()
        s = Sketch(self.xy())
        self.add_operation(Box(s.origin, w=size[0], h=size[1], d=size[2]))
        self.translate(loc)
        self.paint(color)
        self.name = name


class CylinderPart(Part):
    def __init__(self, name, radius, height, loc, color):
        super().__init__()
        s = Sketch(self.xy())
        self.add_operation(Cylinder(s.origin, radius=radius, height=height))
        self.translate(loc)
        self.paint(color)
        self.name = name


class ChessTableScene(Assembly):
    def __init__(self):
        # Table top and legs.
        self.add_component(BoxPart("table_top", [TABLE_TOP_W, TABLE_TOP_D, TABLE_TOP_THICKNESS], [0, 0, TABLE_HEIGHT], "brown"))
        for x in (-TABLE_TOP_W / 2 + 12, TABLE_TOP_W / 2 - 12):
            for y in (-TABLE_TOP_D / 2 + 12, TABLE_TOP_D / 2 - 12):
                self.add_component(CylinderPart("table_leg", 4, TABLE_HEIGHT, [x, y, TABLE_HEIGHT / 2], "dark_brown"))

        # Chair beside the table.
        self.add_component(BoxPart("chair_seat", [42, 38, 6], [0, -105, 42], "reddish_brown"))
        self.add_component(BoxPart("chair_back", [42, 6, 48], [0, -124, 66], "reddish_brown"))
        for x in (-16, 16):
            for y in (-118, -92):
                self.add_component(CylinderPart("chair_leg", 2.5, 42, [x, y, 21], "dark_brown"))

        # Chess board on table.
        board_z = TABLE_HEIGHT + TABLE_TOP_THICKNESS / 2 + BOARD_THICKNESS / 2 + 1
        board_size = SQUARE * 8
        self.add_component(BoxPart("board_base", [board_size + 4, board_size + 4, BOARD_THICKNESS], [0, 0, board_z], "tan"))
        for file in range(8):
            for rank in range(8):
                color = "white" if (file + rank) % 2 == 0 else "black"
                x = (file - 3.5) * SQUARE
                y = (rank - 3.5) * SQUARE
                self.add_component(BoxPart(f"square_{file}_{rank}", [SQUARE, SQUARE, 1.2], [x, y, board_z + 2.7], color))

        # Placeholder pieces. The Prototype subagent should replace these with
        # the real CADBuildr chess Part classes and export each unique piece.
        piece_z = board_z + 7
        back_rank = ["rook", "knight", "bishop", "queen", "king", "bishop", "knight", "rook"]
        for side, rank_y, pawn_y, color in (("white", -3.5, -2.5, "light_blue"), ("black", 3.5, 2.5, "dark_bluish_gray")):
            for file, piece in enumerate(back_rank):
                x = (file - 3.5) * SQUARE
                self.add_component(CylinderPart(f"{side}_{piece}_{file}", 3.2, 10 if piece != "king" else 14, [x, rank_y * SQUARE, piece_z], color))
            for file in range(8):
                x = (file - 3.5) * SQUARE
                self.add_component(CylinderPart(f"{side}_pawn_{file}", 2.6, 8, [x, pawn_y * SQUARE, piece_z], color))


show(ChessTableScene())
