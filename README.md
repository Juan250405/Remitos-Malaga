# Málaga · Sistema de Remitos

## Requisitos

- [Node.js](https://nodejs.org/) versión 18 o superior

## Primera vez (instalar dependencias)

Abrí una terminal en la carpeta del proyecto y ejecutá:

```
npm install
```

Esto instala Express, CORS y la librería de Google.

## Correr el servidor

```
node server.js
```

Deberías ver:

```
  Servidor Málaga activo → http://localhost:3000
```

## Usar la aplicación

Con el servidor corriendo, abrí el navegador en:

```
http://localhost:3000
```

> **No abras el index.html directamente con doble clic** — necesita pasar por el servidor para poder comunicarse con Google Sheets.

## Cómo funciona la integración con Sheets

1. Cada vez que hacés clic en **Generar PDF**, el servidor escribe una fila por cada producto en la hoja **"Pedidos"** del Google Sheet.
2. Si la hoja "Pedidos" no existe, se crea automáticamente con los encabezados.
3. Un toast en pantalla confirma cuántas filas se registraron (o avisa si hubo un error).

### Columnas registradas

| Fecha | N° Remito | Cliente | Dirección | Día de entrega | Producto | Precio Unit. | Cantidad | Total |

## Archivos importantes

| Archivo | Descripción |
|---|---|
| `server.js` | Servidor Node.js (intermediario con Google Sheets) |
| `credentials.json` | Credenciales de la cuenta de servicio (no compartir) |
| `index.html` | Interfaz del sistema de remitos |
| `app.js` | Lógica del frontend |

## Seguridad

El archivo `credentials.json` contiene una clave privada. **No lo subas a GitHub ni lo compartas.**
