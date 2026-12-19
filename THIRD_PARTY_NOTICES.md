# Third-Party Notices

This product redistributes third-party software in its container image. The
notice below satisfies the attribution requirement of the applicable license.

## 1. PocketBase

Bundled into the container image. Downloaded at build time by the `Dockerfile`
(`ARG PB_VERSION`) from the official release, and not modified.

- Upstream: <https://github.com/pocketbase/pocketbase>
- License: **MIT**
- Copyright (c) 2022 - present, Gani Georgiev

```
Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## 2. Base image

`alpine:3.21` (Alpine Linux). Contains busybox (GPL-2.0) and musl (MIT); source
at <https://alpinelinux.org/downloads/>. `ca-certificates`, `tzdata`, `curl`
and `unzip` are installed from the Alpine repositories under their respective
licenses.

## 3. Browser code

The widget (`pb_public/widget.js`), inbox (`pb_public/inbox/index.html`) and demo page
(`pb_public/demo/index.html`) are self-contained: no JavaScript libraries, fonts,
stylesheets or images are loaded from public CDNs at runtime.
