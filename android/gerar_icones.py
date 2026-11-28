#!/usr/bin/env python3
"""Gera os icones do app a partir da logo oficial (icon.png na raiz do projeto).

- mipmap-*/ic_launcher.png        -> quadrado arredondado, fundo branco + logo (Android 7)
- mipmap-*/ic_launcher_round.png  -> circular, fundo branco + logo (Android 7.1)
- mipmap-*/ic_launcher_foreground.png + mipmap-anydpi-v26/*.xml -> adaptive icon
- mipmap-*/ic_launcher_monochrome.png -> camada monocromatica (icones com tema, Android 13+)

A logo entra no lugar do antigo tile amarelo: e a mesma arte de sempre, com o papel
branco virando transparencia para assentar no fundo branco do icone.
"""
import os

from PIL import Image, ImageDraw

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(RAIZ, "android", "res")
LOGO_PNG = os.path.join(RAIZ, "icon.png")

DENSIDADES = {"mdpi": 1.0, "hdpi": 1.5, "xhdpi": 2.0, "xxhdpi": 3.0, "xxxhdpi": 4.0}

BRANCO = (255, 255, 255, 255)
FUNDO = "#FFFFFF"
AMPLIACAO = 4  # supersampling para as bordas ficarem lisas

ADAPTIVE_XML = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome" />
</adaptive-icon>
"""


def carregar_logo():
    """Logo sem o papel branco do fundo (o icone ja tem fundo branco)."""
    im = Image.open(LOGO_PNG).convert("RGBA")
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if r > 246 and g > 246 and b > 246:
                px[x, y] = (255, 255, 255, 0)
    caixa = im.getchannel("A").getbbox()
    return im.crop(caixa) if caixa else im


LOGO = carregar_logo()


def mascara(tamanho, raio_rel, circular=False):
    escala = 4
    lado = tamanho * escala
    m = Image.new("L", (lado, lado), 0)
    d = ImageDraw.Draw(m)
    if circular:
        d.ellipse((0, 0, lado - 1, lado - 1), fill=255)
    else:
        d.rounded_rectangle((0, 0, lado - 1, lado - 1), radius=int(lado * raio_rel), fill=255)
    return m.resize((tamanho, tamanho), Image.LANCZOS)


def logo_em(lado, fracao):
    """Logo centralizada ocupando `fracao` do lado (RGBA do tamanho pedido)."""
    im = Image.new("RGBA", (lado, lado), (0, 0, 0, 0))
    alvo = max(1, int(round(lado * fracao)))
    k = alvo / max(LOGO.width, LOGO.height)
    w = max(1, int(round(LOGO.width * k)))
    h = max(1, int(round(LOGO.height * k)))
    arte = LOGO.resize((w, h), Image.LANCZOS)
    im.paste(arte, ((lado - w) // 2, (lado - h) // 2), arte)
    return im


def silhueta_em(lado, fracao):
    """Mesma logo em preto chapado, para o tema de icones do Android 13+."""
    im = logo_em(lado, fracao)
    preto = Image.new("RGBA", (lado, lado), (0, 0, 0, 255))
    preto.putalpha(im.getchannel("A"))
    return preto


def main():
    for nome, fator in DENSIDADES.items():
        pasta = os.path.join(RES, "mipmap-" + nome)
        os.makedirs(pasta, exist_ok=True)

        # legado: quadrado arredondado e circular, fundo branco + logo
        lado = int(round(48 * fator))
        grande = lado * AMPLIACAO
        for arquivo, circulo in (("ic_launcher.png", False), ("ic_launcher_round.png", True)):
            tile = Image.new("RGBA", (grande, grande), BRANCO)
            tile.putalpha(mascara(grande, 0.22, circulo))
            tile = Image.alpha_composite(tile, logo_em(grande, 0.80))
            tile.resize((lado, lado), Image.LANCZOS).save(os.path.join(pasta, arquivo), optimize=True)

        # adaptive: logo dentro da zona segura (66%) sobre o fundo branco
        canvas = int(round(108 * fator))
        logo_em(canvas * AMPLIACAO, 0.60).resize((canvas, canvas), Image.LANCZOS).save(
            os.path.join(pasta, "ic_launcher_foreground.png"), optimize=True)
        silhueta_em(canvas * AMPLIACAO, 0.60).resize((canvas, canvas), Image.LANCZOS).save(
            os.path.join(pasta, "ic_launcher_monochrome.png"), optimize=True)

    anydpi = os.path.join(RES, "mipmap-anydpi-v26")
    os.makedirs(anydpi, exist_ok=True)
    for arquivo in ("ic_launcher.xml", "ic_launcher_round.xml"):
        with open(os.path.join(anydpi, arquivo), "w", encoding="utf-8") as f:
            f.write(ADAPTIVE_XML)

    valores = os.path.join(RES, "values")
    os.makedirs(valores, exist_ok=True)
    with open(os.path.join(valores, "colors.xml"), "w", encoding="utf-8") as f:
        f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
                '    <color name="ic_launcher_background">%s</color>\n</resources>\n' % FUNDO)

    print("icones gerados a partir de icon.png (fundo %s)" % FUNDO)


if __name__ == "__main__":
    main()
