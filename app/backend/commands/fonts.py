"""./slide fonts: a font from Google Fonts, only when asked (app/backend/fonts.py has its own parser)."""


def add(sub):
    sub.add_parser("fonts", prog="./slide fonts", add_help=False, help="get a font from Google Fonts by its name, only when asked: kept in the library's fonts/ and your own fonts folder",
                   description='./slide fonts get "Name" [--yes]')


def forward(argv):
    import fonts  # app/backend/fonts.py
    return fonts.main(argv[1:])
