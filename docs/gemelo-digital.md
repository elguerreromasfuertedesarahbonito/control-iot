# Gemelo digital de la unidad 01

CONTROL incluye el modelo de `mini-excavadora.scad` provisto para la práctica 5.4. La geometría se exporta en 14 mallas con sus colores. El visor crea pivotes con nombres estables y calcula la extensión de los pistones y la posición de las zapatas en tiempo real. El GLB pesa 2.65 MB y Three.js 0.187.0 se sirve desde GitHub Pages.

```mermaid
flowchart LR
  J[Joysticks y botones] --> C[Coordinador de CONTROL]
  G[Cámara y sensores] --> C
  A[Terra AI] --> C
  C -->|HTTPS| B[FastAPI existente]
  B <--> D[(RDS)]
  B -->|WSS de la unidad| W[Cliente WebSocket compartido]
  B -->|WSS del dispositivo| P[Excavadora física]
  W --> M[MONITOREO]
  W --> T[Gemelo en CONTROL, MONITOREO o Terra AI]
```

## Uso

- Selecciona la unidad 01. Una sesión activa de observación puede ver el gemelo en MONITOREO aunque otra sesión tenga el control. Para enviar órdenes, toma la reserva conforme al rol.
- Usa los joysticks o Terra AI como de costumbre. El visor refleja los eventos, incluidos los de otra sesión. Su panel conserva la pose al cambiar de vista o abrir el chat.
- En CONTROL, abre **Gestos y sensores**. Elige **Cámara**, concede acceso y muestra ambas palmas abiertas y quietas. La calibración y la habilitación se realizan automáticamente. La vista superpone las articulaciones de ambas manos y muestra el gesto detectado. Cada gesto estable envía una sola orden. Vuelve a neutral antes de repetirlo. Si pierdes el seguimiento, vuelve a mostrar ambas manos en neutral. Después de **DETENER**, retira una mano del encuadre antes de volver a habilitar. Los fotogramas se procesan en el navegador con MediaPipe.
- Para **Sensores del teléfono**, mantén el teléfono en vertical, calibra y conserva pulsada la habilitación mientras mueves. La vista muestra el giro, la inclinación, la aceleración y el comando detectado. Soltar, perder la lectura, cerrar el diálogo o pulsar **DETENER** libera el control.
- Para alternar la luz por cámara, mantén la mano izquierda abierta y quieta. Extiende solo el índice y el meñique de la derecha durante medio segundo. Se envía el mismo pulso que con el botón **Luz**. Vuelve a mostrar ambas palmas abiertas antes de repetir.
- Arrastra el modelo para orbitar. Los botones **+**, **−** y **Restablecer cámara** afectan solo el punto de vista. Si el navegador admite pantalla completa, aparece el botón correspondiente.
- La sección DEMO conserva las secuencias del servidor y anima los pasos recibidos durante la sesión.

## Mapa y límites

| Código | Movimiento | Articulación |
| --- | --- | --- |
| 1 / 2 | Avanzar / Retroceder | Ambas orugas en el mismo sentido |
| 3 / 4 | Girar a izquierda / derecha | Orugas en sentidos opuestos |
| 5 / 6 | Subir / Bajar brazo | Brazo con antebrazo, cucharón y pistones acoplados |
| 7 / 8 | Cabina a izquierda / derecha | Plataforma superior, nombres de API `ABRIR_PALA` y `CERRAR_PALA` |
| 9 | Detener | Interrumpe la animación activa |
| 10 / 11 | Sonido / Luz | Indicadores de accesorios de la unidad 01 y luz del modelo |

La escala inicial es de 25 mm por unidad del archivo SCAD. En posición neutral el modelo ocupa aproximadamente 102 × 75 × 60 mm (largo × alto × ancho). El desplazamiento se estima a 0.08 m/s, el giro diferencial a ±0.024 m/s por oruga, el brazo a 32°/s entre −26° y 48°, y la cabina a 66°/s entre −180° y 180°. Estas cifras son parámetros del visor pendientes de medir en la unidad física.

Una orden manual sin duración explícita anima hasta 1 s. Para una orden temporizada se usa el valor WSS de hasta 10 s. Los pasos de DEMO usan su duración publicada. STOP, pausas, cancelación, límites mecánicos del modelo, desconexión o vencimiento frenan la animación. El siguiente evento válido puede iniciar otro movimiento. Al conectar, la bienvenida sirve para establecer contexto y preservar el orden del estado. Un paso de una ejecución empezada antes de la conexión requiere un nuevo inicio de DEMO.

La latencia indicada mide recepción WSS a renderizado en el navegador. La posición, los ángulos y el estado de los accesorios son estimados. El dispositivo carece de retroalimentación de esas variables. El sistema calcula una pose relativa a su punto de partida digital, sin corregir diferencias físicas acumuladas.

## Código y verificación

- `assets/models/` incluye la fuente OpenSCAD y el GLB publicado.
- `tools/build-twin-model.mjs` exporta las piezas y sus colores. Para regenerar, instala OpenSCAD y ejecuta `node tools/build-twin-model.mjs`. Si OpenSCAD no está en PATH, pasa la ruta de su ejecutable como primer argumento.
- `assets/js/twin-model.js` arma el modelo; `twin-motion.js` integra la cinemática; `twin-sync.js` filtra los eventos; `twin-view.js` mueve un mismo canvas entre las vistas.
- `assets/js/inputs/` adapta la cámara y los sensores de 5.1 y 5.2 a la reserva y al coordinador existente.
- `npm test` valida los movimientos, límites, STOP, reconexión, eventos duplicados, pasos de DEMO y carga del GLB. `npm start` sirve la app en `http://127.0.0.1:4173/`. La publicación se realiza con el workflow de Pages del repositorio CONTROL.

### Comprobación física pendiente

Con supervisión, compara el SCAD con vistas frontal, posterior, lateral izquierda y derecha, superior y en perspectiva. Mide la distancia entre orugas, el tamaño del chasis y la posición de los pivotes para documentar desviaciones. Después prueba pulsos cortos con la excavadora en un espacio despejado y compara distancias, ángulos y tiempos antes de ajustar la escala o velocidad. Registra por separado la latencia de renderizado, la diferencia con la respuesta física, los FPS de escritorio y teléfono, la captura de cámara y sensores, la prueba WSS real desde otra sesión y los pasos de una DEMO real.
