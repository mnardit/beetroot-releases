<p align="center">
  <img src="docs/screenshots/hero-dark.png" alt="Beetroot — gestor de portapapeles para Windows" width="700" />
</p>

<h1 align="center">Beetroot</h1>

<p align="center">
  <a href="https://github.com/mnardit/beetroot-releases">Código fuente</a> · <a href="CONTRIBUTING.md">Contribuir</a> · <a href="https://max.nardit.com">Max Nardit</a>
</p>

<p align="center">
  <a href="https://github.com/mnardit/beetroot-releases/releases/latest"><img src="https://img.shields.io/github/v/release/mnardit/beetroot-releases?label=version" alt="Versión"></a>
  <a href="https://github.com/mnardit/beetroot-releases/releases"><img src="https://img.shields.io/github/downloads/mnardit/beetroot-releases/total" alt="Descargas"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/price-free-brightgreen" alt="Gratis">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-blue" alt="Apache 2.0"></a>
</p>

<p align="center">
  <a href="https://github.com/mnardit/beetroot-releases/releases/latest"><strong>Descargar Beetroot (gratis)</strong></a> · <a href="https://apps.microsoft.com/detail/9ng50mkds58x">Microsoft Store</a> · <a href="https://max.nardit.com/beetroot">Sitio web</a> · <a href="https://github.com/mnardit/beetroot-releases/releases">Changelog</a>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.de.md">Deutsch</a> · <b>Español</b> · <a href="README.ru.md">Русский</a> · <a href="README.zh.md">中文</a> · <a href="README.ja.md">日本語</a>
</p>

Soy [Max Nardit](https://max.nardit.com). Creé Beetroot para gestionar el portapapeles de Windows. Es gratis y de código abierto. No hay anuncios, periodos de prueba ni planes de pago.

`Win+V` viene bien para recuperar algo que acabas de copiar. Para encontrar aquel comando del martes pasado, escribe en Beetroot la parte que recuerdes, filtra los clips de texto por la aplicación de origen y pulsa `Intro` para pegarlo. El historial se conserva al reiniciar el equipo.

## Novedades de la versión 1.6.8

**Etiquetas.** Pulsa `Alt+G` para etiquetar un clip. Para filtrar por etiqueta, pulsa `Ctrl+G` o escribe `#work` en el buscador. Si aún no tienes etiquetas, Beetroot añade cuatro de ejemplo (`work`, `personal`, `code` e `ideas`). Puedes cambiarles el nombre o borrarlas. La limpieza automática conserva los clips con estrella o etiqueta.

**Escribe en tu idioma.** Ya puedes escribir en chino, japonés o coreano nada más abrir Beetroot. También corregí problemas con los acentos, las teclas muertas y AltGr en los teclados en español, francés, alemán y polaco. Gracias por avisarme de los fallos.

**Una interfaz más clara.** Rediseñé la lista de clips, la configuración y la guía de bienvenida. Ahora es más fácil encontrar los atajos.

## Capturas de pantalla

<p align="center">
  <img src="docs/screenshots/tags.png" alt="Filtrar clips por etiqueta" width="46%">
  <img src="docs/screenshots/preview-image.png" alt="Una imagen ampliada en la vista previa" width="46%">
</p>

<details>
<summary>Más capturas de pantalla</summary>

|                                                                                                     |                                                                                                    |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/hero-light.png" alt="Tema claro" width="400">                            | <img src="docs/screenshots/search.png" alt="Coincidencias resaltadas en la búsqueda" width="400">  |
| <img src="docs/screenshots/masked.png" alt="Contraseña oculta con la opción «Mostrar»" width="400"> | <img src="docs/screenshots/exclude-app.png" alt="Excluir los clips de una aplicación" width="400"> |
| <img src="docs/screenshots/ai-menu.png" alt="Transformaciones con IA" width="400">                  | <img src="docs/screenshots/settings-appearance.png" alt="Temas en la configuración" width="400">   |

</details>

## Instalación

Para Windows 10 y 11, descarga el [instalador x64 (.exe o .msi)](https://github.com/mnardit/beetroot-releases/releases/latest) o usa [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x). También puedes instalar Beetroot con un gestor de paquetes.

```powershell
# WinGet
winget install MNardit.Beetroot

# Scoop
scoop bucket add beetroot https://github.com/mnardit/scoop-bucket
scoop install beetroot

# Chocolatey
choco install beetroot
```

Puedes elegir entre 26 idiomas para la interfaz y 9 temas.

## Buscar y usar un clip

Pulsa `Ctrl` y la tecla a la izquierda del `1` y empieza a escribir. La búsqueda tolera errores de tecleo y también encuentra palabras en las notas y los títulos de las ventanas. Haz clic en `.*` para usar una expresión regular. Con `#work invoice` buscas «invoice» en los clips con la etiqueta `work`.

Haz `Ctrl+clic` en varios clips de texto para pegarlos juntos. Pulsa `Espacio` en la lista para ver código, añadir una nota o ampliar y desplazar una imagen. Para sacar el texto de una captura, haz clic derecho sobre ella y elige **Extraer texto (OCR)**. Windows lo hace en tu equipo.

`Alt+T` abre el menú **Transformar**. Puedes ordenar líneas y eliminar duplicados sin conexión.

Para traducir, resumir o usar tus propios prompts, configura un modelo en **Configuración > AI**. Usa tu propia clave de API de OpenAI, Gemini, Anthropic o DeepSeek, o ejecuta un modelo local con Ollama o LM Studio. No necesitas una suscripción a Beetroot. Los modelos que admiten imágenes, tanto locales como en la nube, pueden leer el texto de una captura o describir una imagen. [Configurar la IA](docs/public/AI_SETUP.md) · [Guía de uso](docs/public/USER_GUIDE.md)

## Atajos de teclado

El primer atajo funciona en cualquier aplicación. Los demás se usan con la lista de clips abierta.

| Teclas                                | Acción                                                            |
| ------------------------------------- | ----------------------------------------------------------------- |
| `Ctrl` + tecla a la izquierda del `1` | Mostrar u ocultar Beetroot                                        |
| `↑` / `↓`                             | Seleccionar un clip                                               |
| `←` / `→`                             | Cambiar de pestaña si el buscador está vacío                      |
| `Intro` / `Ctrl+C`                    | Pegar / copiar                                                    |
| `Ctrl+1` a `Ctrl+9`                   | Pegar o copiar uno de los nueve primeros clips de la lista actual |
| `Espacio`                             | Abrir o cerrar la vista previa                                    |
| `Alt+S`                               | Poner o quitar una estrella                                       |
| `Alt+G` / `Ctrl+G`                    | Editar etiquetas / filtrar por etiqueta                           |
| `Alt+T` / `Mayús+F10`                 | Abrir Transformar / el menú contextual                            |
| `Alt+P` / `Alt+F`                     | Fijar la ventana / abrirla junto al cursor                        |
| `Alt+Supr` / `Ctrl+Z`                 | Borrar / deshacer un borrado reciente                             |
| `Esc`                                 | Cerrar un menú, borrar la búsqueda u ocultar Beetroot             |

En **Configuración > Atajos** puedes cambiar el atajo global, asignar uno para pegar sin formato y modificar los de fijar la ventana y seguir el cursor. [Todos los atajos](docs/public/KEYBOARD_SHORTCUTS.md)

## Preguntas frecuentes

**¿Qué se queda en mi equipo?** No recopilo estadísticas de uso ni informes de fallos. Beetroot guarda el historial y las etiquetas en una base de datos local sin cifrar y las imágenes en archivos PNG. Si usas IA en la nube, el proveedor elegido recibe el texto completo o la imagen del clip que elegiste y tu prompt. No se adjuntan notas, etiquetas ni otros clips. [Privacidad](PRIVACY.md)

**¿Y las contraseñas?** Beetroot omite lo que la aplicación de origen excluye de la supervisión o del historial del portapapeles de Windows. Oculta las posibles contraseñas y claves en la lista y la vista previa. Con **Mostrar** verás el original, que sigue guardado. Para no volver a guardar clips de una aplicación, haz clic derecho en uno de ellos y elige **No guardar de …**. También puedes pausar la supervisión antes de copiar. La supervisión se reanuda al reiniciar Beetroot.

**¿Dónde se guarda mi clave de API?** En el Administrador de credenciales de Windows, aparte de la configuración. Haz clic en **Guardar clave ahora** en **Configuración > AI**. Beetroot usa esa clave para las transformaciones en la nube y al hacer clic en **Probar**. La prueba no envía ningún clip.

**¿Puedo trabajar sin conexión?** Sí. El historial y la búsqueda funcionan sin conexión. El OCR de Windows también funciona sin conexión una vez instalado un idioma compatible. La instalación puede requerir internet. Puedes usar un modelo descargado en un servidor local sin conexión. Comprueba qué registra y reenvía el servidor.

**¿Dónde están mis datos?** La carpeta predeterminada es `%APPDATA%\com.beetroot.desktop\`. En **Configuración > Datos** verás la que estás usando. Sal de Beetroot desde el icono del área de notificación antes de [copiar toda la carpeta](PRIVACY.md#exporting-clipboard-history). Los ajustes y las claves se guardan aparte. Mantén la carpeta fuera de OneDrive, Dropbox, Google Drive y las unidades de red. Las copias automáticas de la base de datos no incluyen imágenes ni ajustes.

**¿Cuántos clips guarda Beetroot?** El límite predeterminado es de 500 clips, sin contar los que tienen estrella o etiqueta. El valor numérico más alto que puedes elegir en Configuración es 1000. Beetroot puede leer límites guardados de hasta 10 000. La limpieza es periódica. Para quitar clips de inmediato, bórralos o vacía el historial.

**¿Cómo se actualiza?** La versión independiente busca actualizaciones en GitHub al iniciarse. Tú decides cuándo instalarlas. Puedes desactivar la búsqueda automática en **Configuración > General** o buscar a mano en **Configuración > Acerca de**. Microsoft Store actualiza su propia versión.

## Solución de problemas

**El atajo no responde.** Busca el icono de Beetroot en el área de notificación y prueba otro atajo en Configuración. Puede que otra aplicación ya use esa combinación.

**El clip se copió, pero no se pegó.** Puede pasar si la ventana está fija, si elegiste **Solo copiar** o si el campo de destino ya no está activo. Haz clic donde quieras pegar y pulsa `Ctrl+V`. Windows también puede bloquear el pegado automático en aplicaciones con permisos de administrador.

**El OCR no reconoce el texto.** En Windows, abre **Configuración > Hora e idioma > Idioma y región** (**Idioma** en Windows 10) y comprueba que tengas instalado el OCR de tu idioma. Prueba con una captura más nítida.

**Falla la actualización.** Si usas la versión 1.0.5 o una anterior, [descarga el instalador más reciente](https://github.com/mnardit/beetroot-releases/releases/latest) y actualiza a mano.

**Windows SmartScreen muestra un aviso.** Puede ocurrir si Windows no reconoce al editor. Beetroot comprueba la firma de actualización de Tauri. La firma del editor en Windows es independiente. Descarga Beetroot desde [GitHub Releases](https://github.com/mnardit/beetroot-releases/releases) o [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x). [Más respuestas](docs/public/FAQ.md)

## Sugerencias y errores

[Informa de un error o propón una función](https://github.com/mnardit/beetroot-releases/issues). Dime qué versiones de Beetroot (**Configuración > Acerca de**) y de Windows (`winver`) usas y cómo puedo reproducir el problema. Quita los clips privados y las claves de las capturas y oculta los nombres de las aplicaciones y las rutas de archivos antes de compartir datos de diagnóstico. Comunica los problemas de seguridad [en privado](SECURITY.md).

## Cómo colaborar

Agradezco las traducciones y las pequeñas correcciones. Si tienes en mente un cambio grande, háblalo conmigo primero. Para desarrollar la parte nativa necesitas Windows. Las comprobaciones del frontend también funcionan en Linux y macOS. No necesitas claves de firma.

[Código fuente](https://github.com/mnardit/beetroot-releases) · [Cómo colaborar](CONTRIBUTING.md) · [Arquitectura](docs/architecture.md) · [Documentación](docs/public/index.md) · [Historial de cambios](CHANGELOG.md)

## Licencia y créditos

Beetroot se distribuye bajo la licencia [Apache License 2.0](LICENSE). Puedes usarlo en casa o en el trabajo, modificarlo y compartirlo. Consulta los detalles en la licencia. Autoría: [NOTICE](NOTICE) · [Licencias de terceros](THIRD_PARTY_NOTICES.md) · [Condiciones de uso](TERMS.md)

[Tauri 2](https://tauri.app/) · React 19 · TypeScript · Rust · SQLite

[Fuentes y SIL Open Font License](src/fonts/OFL.txt) · [Inter](https://github.com/rsms/inter) · [Open Sans](https://github.com/googlefonts/opensans) · [Montserrat](https://github.com/JulietaUla/montserrat) · [Noto Sans](https://github.com/notofonts/latin-greek-cyrillic) · [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono)
