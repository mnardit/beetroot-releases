# Beetroot

[English](README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Русский](README.ru.md) · [中文](README.zh.md) · [日本語](README.ja.md)

**[Beetroot 1.6.8](https://github.com/mnardit/beetroot-releases/releases/tag/v1.6.8)** · [Descargar para Windows](https://github.com/mnardit/beetroot-releases/releases/latest) · [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x) · [Sitio web](https://max.nardit.com/beetroot)

Soy [Max Nardit](https://max.nardit.com). Creé Beetroot para gestionar el portapapeles de Windows. Es gratis y de código abierto.

Win+V viene bien para recuperar algo que acabas de copiar. ¿Y si buscas un comando que copiaste el martes pasado? En Beetroot puedes escribir la parte que recuerdes, filtrar por la aplicación de origen y pulsar Intro para pegarlo. El historial se conserva al reiniciar el equipo.

## Novedades de la versión 1.6.8

**Etiquetas.** Pulsa `Alt+G` para etiquetar un clip. Para filtrar por etiqueta, pulsa `Ctrl+G` o escribe `#work` en el buscador. Si aún no tienes etiquetas, Beetroot añade cuatro de ejemplo (`work`, `personal`, `code` e `ideas`). Puedes cambiarles el nombre o borrarlas. La limpieza automática conserva los clips con estrella o etiqueta.

**Escribe en tu idioma.** Ya puedes escribir en chino, japonés o coreano nada más abrir Beetroot. También corregí problemas con los acentos, las teclas muertas y AltGr en los teclados en español, francés, alemán y polaco. Gracias por avisarme de los fallos.

**Una interfaz más clara.** Rediseñé la lista de clips, la configuración y la guía de bienvenida. Ahora es más fácil encontrar los atajos.

## Capturas de pantalla

<p align="center">
  <img src="docs/screenshots/hero-dark.png" alt="Historial del portapapeles con el tema oscuro de Beetroot" width="700">
</p>

<p align="center">
  <img src="docs/screenshots/tags.png" alt="Cómo editar las etiquetas de un clip" width="46%">
  <img src="docs/screenshots/preview-image.png" alt="Una imagen ampliada en la vista previa" width="46%">
</p>

## Instalación

Para Windows 10 y 11, descarga el [instalador x64 (.exe o .msi)](https://github.com/mnardit/beetroot-releases/releases/latest) o usa [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x). Si prefieres un gestor de paquetes, elige el bloque que le corresponda.

```powershell
# WinGet
winget install MNardit.Beetroot

# Scoop
scoop bucket add beetroot https://github.com/mnardit/scoop-bucket
scoop install beetroot

# Chocolatey
choco install beetroot
```

## Buscar y usar un clip

Pulsa `` Ctrl+` `` (Ctrl y la tecla del acento grave) y empieza a escribir. Prueba con una palabra de una nota o pulsa `.*` para usar una expresión regular. Con `#work invoice` buscas «invoice» en los clips con la etiqueta `work`.

Haz Ctrl+clic en varios clips de texto para pegarlos juntos. Pulsa la barra espaciadora en la lista para ver código, añadir una nota o ampliar y desplazar una imagen. Para sacar el texto de una captura, haz clic derecho sobre ella y elige **Extraer texto (OCR)**. Windows lo hace en tu equipo.

`Alt+T` abre el menú **Transformar**. Puedes ordenar líneas y eliminar duplicados sin conexión. Para traducir o resumir, configura OpenAI, Gemini, Anthropic, DeepSeek o un modelo local en **Configuración > AI**. [Configurar la IA](docs/public/AI_SETUP.md) · [Guía de uso](docs/public/USER_GUIDE.md)

## Atajos de teclado

El primer atajo funciona en cualquier aplicación. Los demás se usan con la lista de clips abierta.

| Teclas                  | Acción                                                  |
| ----------------------- | ------------------------------------------------------- |
| `` Ctrl+` ``            | Mostrar u ocultar Beetroot                              |
| `↑` / `↓`               | Seleccionar un clip                                     |
| `←` / `→`               | Cambiar de pestaña si el buscador está vacío            |
| `Enter` / `Ctrl+C`      | Pegar / copiar                                          |
| `Ctrl+1` a `Ctrl+9`     | Usar uno de los nueve primeros clips de la lista actual |
| `Space`                 | Abrir o cerrar la vista previa                          |
| `Alt+S`                 | Poner o quitar una estrella                             |
| `Alt+G` / `Ctrl+G`      | Editar etiquetas / filtrar por etiqueta                 |
| `Alt+T` / `Shift+F10`   | Abrir Transformar / el menú contextual                  |
| `Alt+P` / `Alt+F`       | Fijar la ventana / abrirla junto al puntero             |
| `Alt+Delete` / `Ctrl+Z` | Borrar / deshacer un borrado reciente                   |
| `Esc`                   | Cerrar un menú, borrar la búsqueda u ocultar Beetroot   |

En **Configuración > Atajos** puedes cambiar el atajo global, asignar uno para pegar sin formato y modificar los de fijar la ventana y seguir el cursor. [Todos los atajos](docs/public/KEYBOARD_SHORTCUTS.md)

## Preguntas frecuentes

**¿Qué se queda en mi equipo?** Beetroot no recoge telemetría. Guarda el historial y las etiquetas en una base de datos local sin cifrar, y las imágenes en archivos PNG. Si usas IA en la nube, el proveedor elegido recibe el texto completo o la imagen del clip, tu petición, una instrucción de Beetroot y los ajustes del modelo. No se adjuntan notas, etiquetas ni otros clips. [Privacidad](PRIVACY.md)

**¿Y las contraseñas?** Beetroot omite lo que la aplicación de origen excluye de la supervisión o del historial del portapapeles de Windows. Oculta las posibles contraseñas y claves en la lista y la vista previa. Con **Mostrar** verás el original, que sigue guardado. Para excluir en adelante una aplicación, haz clic derecho en uno de sus clips y elige **No guardar de …**. También puedes pausar la supervisión antes de copiar.

**¿Dónde se guarda mi clave de API?** Pulsa **Guardar clave ahora** en **Configuración > AI** para guardarla en el Administrador de credenciales de Windows. Beetroot la usa para las transformaciones en la nube y al pulsar **Probar**. La prueba no envía ningún clip.

**¿Puedo trabajar sin conexión?** Sí. El historial, la búsqueda y el OCR de Windows funcionan sin internet. También puedes usar un modelo descargado en un servidor local. Comprueba qué registra y reenvía el servidor.

**¿Dónde están mis datos?** La carpeta predeterminada es `%APPDATA%\com.beetroot.desktop\`. En **Configuración > Datos** verás la que estás usando. Sal de Beetroot desde el icono del área de notificación antes de [copiar toda la carpeta](PRIVACY.md#exporting-clipboard-history). Los ajustes y las claves se guardan aparte.

**¿Cómo se actualiza?** La versión independiente busca actualizaciones en GitHub al iniciarse. Tú decides cuándo instalarlas. Puedes desactivar la búsqueda automática en **Configuración > General** o buscar a mano en **Acerca de**. Microsoft Store actualiza su propia versión.

## Solución de problemas

**El atajo no responde.** Busca el icono de Beetroot en el área de notificación y prueba otro atajo en Configuración. Puede que otra aplicación ya use esa combinación.

**El clip se copió, pero no se pegó.** Puede pasar si la ventana está fija, si elegiste «Solo copiar» o si se cerró el campo de destino. Haz clic donde quieras pegar y pulsa `Ctrl+V`. Windows también puede bloquear el pegado automático en aplicaciones con permisos de administrador.

**El OCR no reconoce el texto.** Comprueba que Windows tenga instalado el paquete de idioma. Prueba con una captura más nítida.

**Falla la actualización o aparece SmartScreen.** Si usas la versión 1.0.5 o una anterior, actualiza a mano. Descarga el instalador de [GitHub Releases](https://github.com/mnardit/beetroot-releases/releases) y comprueba su procedencia antes de ejecutarlo. La firma de actualización de Tauri y la firma del editor de Windows son independientes. [Más respuestas](docs/public/FAQ.md)

## Comentarios

[Comunica un fallo o propón una función](https://github.com/mnardit/beetroot-releases/issues). Dime qué versiones de Beetroot (**Configuración > Acerca de**) y de Windows (`winver`) usas y cómo puedo reproducir el problema. Quita los clips privados y las claves de las capturas. Comunica los problemas de seguridad [en privado](SECURITY.md).

## Cómo colaborar

Agradezco las traducciones y las pequeñas correcciones. Si tienes en mente un cambio grande, háblalo conmigo primero. Para desarrollar la parte nativa necesitas Windows. Las comprobaciones de la interfaz también funcionan en Linux y macOS. No necesitas claves de firma.

[Código fuente](https://github.com/mnardit/beetroot-releases) · [Cómo colaborar](CONTRIBUTING.md) · [Arquitectura](docs/architecture.md) · [Documentación](docs/public/index.md) · [Historial de cambios](CHANGELOG.md)

## Licencia y créditos

La [licencia Apache 2.0](LICENSE) permite el uso personal y comercial, la modificación y la redistribución conforme a sus condiciones. [Autoría](NOTICE) · [Licencias de terceros](THIRD_PARTY_NOTICES.md) · [Condiciones de uso](TERMS.md)

[Tauri 2](https://tauri.app/) · React 19 · TypeScript · Rust · SQLite

[Fuentes y SIL Open Font License](src/fonts/OFL.txt) · [Inter](https://github.com/rsms/inter) · [Open Sans](https://github.com/googlefonts/opensans) · [Montserrat](https://github.com/JulietaUla/montserrat) · [Noto Sans](https://github.com/notofonts/latin-greek-cyrillic) · [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono)
