# FM-1 Pocket Lab

Entorno para probar en la tablet (Android, Chrome) los firmwares de la comunidad del **M-VAVE FM-1**
con el emulador [fm1-emu](https://github.com/joakimeriksson/fm1-emu). Es una PWA: se instala desde
Chrome como una app y funciona en pantalla completa y sin conexión.

**Abrir:** https://edutecnoprofe.github.io/fm1-android/ → menú de Chrome ⋮ → *Instalar aplicación*.

## Qué hace

- **Lanzador** con pestañas:
  - **🔥 Populares**: ordenados por descargas de esta semana en The Firmware Hub.
  - **★ Favoritos**: los marcados con ☆ en la tarjeta o en la barra del emulador.
  - **Todos**: con buscador.
  - **↩ Original**: firmware de fábrica V15 y la V16 oficial (tu copia de `FM-1.fwsc`).
- La lista se actualiza sola **una vez al día** (lo pide el Hub) o con ⟳. Los firmwares que el emulador
  aún no ha probado llevan la etiqueta *sin probar*.
- **↩ Original** en la barra del emulador vuelve al firmware de fábrica desde cualquier firmware.
- **Panel con la distribución del FM-1**: mismas posiciones que el aparato; cada knob es una
  **rueda horizontal** en su sitio.
  - Arrastra la rueda hacia los lados; si la lanzas, sigue girando y frena sola.
  - Vibra en cada paso.
  - La sensibilidad se ajusta en ⚙.
- **Multitouch**:
  - Acordes en el teclado y glissando (deslizar el dedo cambia de nota).
  - Varias ruedas y botones a la vez.
- **Rendimiento**: el % de la barra es la carga del emulador; por encima del 100 % el aparato no llega
  (cortes de sonido, teclas y ruedas que responden tarde). Si pasa varios segundos, sale un aviso con
  **Bajar MHz** y **Búfer de audio grande**. En ⚙ → Rendimiento: tamaño del búfer (en Android empieza
  en «Medio») y datos de carga, velocidad y JIT.

## Controladores MIDI (Akai LPK25 / MPK mini / LPD8…)

Conecta varios a la vez con un **hub USB-C alimentado** y funcionan juntos.

- **Teclado**: sus notas van al MIDI IN del FM-1.
- **Pads** (LPD/MPD o canal 10): controlan botones del FM-1.
  - Fila de abajo, pads 1–4: PLAY, REC, ARP, SEQ.
  - Fila de arriba, pads 5–8: OCT-, OCT+, HOME, EDIT.
- **Knobs**: se reconocen solos con CC 70–77 (MPK mini) y CC 1–8 (LPD8). Mueven las ruedas en este orden:
  KNOB1–4, SELECT, PRESETS, ALGORITHM y MASTER.
- **🎓 Aprender**: toca una rueda o un botón en pantalla, y después mueve el knob o pulsa el pad.
- En ⚙ se elige el papel de cada aparato: Automático / Teclas / Pads / Ignorar.
- **Canal del teclado MIDI** (⚙, guardado para cada firmware). En **SLOOP** y sus derivados viene en
  **canal 4**: ese firmware toca siempre la pista 1, 2 o 3 con un teclado en canal 1, 2 o 3, y la pista
  seleccionada con canal 4 o superior. Los pads conservan su canal (batería en el 10).

### Knobs físicos y calibración

Los knobs físicos tienen topes, pero los encoders del FM-1 no tienen fin. Cada rueda tiene un modo,
que se cambia tocando su nombre o en ⚙, y se guarda para cada firmware:

- **Con tope** (⇤⇥): el knob funciona en relativo.
  - Al llegar a un extremo (0 o 127) se manda una ráfaga que lleva el parámetro a su límite.
  - Desde ahí, knob y parámetro quedan **alineados**: punto verde junto al nombre.
  - Si tocas la rueda en pantalla o un botón del FM-1, se pierde la alineación. Se recupera
    al volver a tocar un extremo.
- **Sin fin** (∞), para menús y listas de presets: mientras mantienes el knob en el extremo,
  la rueda sigue girando despacio.

## Desarrollo

Es una web estática, sin compilar.

```
python -m http.server 8790
```

Abrir http://localhost:8790. Fuera de `localhost` hace falta HTTPS: lo exigen AudioWorklet y Web MIDI.

- `js/catalog.js`: une la lista probada de fm1-emu y la popularidad del Hub. Las guarda un día.
- `js/app.js`: lanzador, arranque del emulador, panel y teclado multitouch.
- `js/wheel.js`: rueda horizontal.
- `js/midi.js`: Web MIDI y calibración de knobs. Basado en el de *daw-infantil*.
- `vendor/fm1-emu/`: emulador (MIT). Ver su README.
- `sw.js`: offline. Guarda la app y los firmwares ya usados.

## Créditos

- Lista de firmwares: [The Firmware Hub – https://thefirmwarehub.com](https://thefirmwarehub.com) (CC-BY-4.0).
  Los textos de cada firmware son de sus autores: cada tarjeta enlaza a su ficha.
- Emulador: [fm1-emu](https://github.com/joakimeriksson/fm1-emu) de Joakim Eriksson (MIT).
- Firmware de fábrica V15: M-VAVE, Apache-2.0 ([fm1_open](https://github.com/m-vave/fm1_open)).
- Proyecto no afiliado a M-VAVE.
