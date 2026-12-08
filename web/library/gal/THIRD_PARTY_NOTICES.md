Native format references used by the SystemC and ExHIBIT codecs:

- GARbro, `ArcFormats/Interheart/ArcFPK.cs`, `ArcFormats/Interheart/ArcFPK2.cs`, `ImageKG.cs`, `ArcFormats/ExHibit/ImageGYU.cs` and `ArcGRP.cs`: https://github.com/morkt/GARbro
- Mersenne Twister algorithm by Makoto Matsumoto and Takuji Nishimura (1997). The legacy initialization used here was checked against the original native engine.

The archive/image format implementations above include adaptations of GARbro's MIT-licensed decoding logic. GARbro is a development reference; it is not downloaded or executed by the application.

Copyright (C) 2015 by morkt

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to
deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or
sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL
THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR
OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.


QLIE / FVP / AST additions (2026-12-06): GARbro `ArcFormats/Qlie/{ArcQLIE,Encryption,QlieMersenneTwister,ImageDPNG,ImageARGB,ArcABMP,ImageABMP}.cs`, `Favorite/{ArcBIN,ImageHZC}.cs` and `ArcAST.cs` are MIT format/decoding references. Copyright (C) 2015-2017 by morkt; the MIT permission and disclaimer above apply to these adaptations as well.

The independent bounded HCB VM and scene translation were checked against the opcode/syscall facts documented in akerou/fvp, PaperBoat258/jfvp and xmoezzz/rfvp. These tools are development references and are not fetched, bundled as runtimes, or executed by the application.

Softpal additions (2026-12-06): GARbro `ArcFormats/Softpal/ArcPAC.cs` and `ImagePGD.cs` are MIT-licensed format/decoding references for PAC/AMUSE, PGD/GE and difference images. Copyright (C) 2014-2017 by morkt; the MIT permission and disclaimer above apply to these adaptations as well.

`softpal-calls.mjs` contains call-name/argument-count ABI facts adapted from Project-Shinkirou/sena-rs (shinki), `crates/pal-script/src/extsig*.rs`, under MPL-2.0, with corrections checked against collected native call handlers. Its source is distributed alongside the application and is explicitly marked MPL-2.0. The license is included in `licenses/softpal-calls-MPL-2.0.txt`. Reference: https://github.com/Project-Shinkirou/sena-rs . No external engine, executable, DLL or Rust runtime is bundled or downloaded by this integration.

Ciel format groundwork (2026-12-06): GARbro `ArcFormats/RPM/ArcARC.cs` is the MIT-licensed reference for RPM index layout and additive index-key handling. Copyright (C) 2015 by morkt; the MIT permission and disclaimer above apply. Ciel bitmap conversion, wrapped-AVI reconstruction and text tokenization were checked against the collected originals; this groundwork does not execute native EXE/DLL code or add an external runtime.

Native CatSystem2 additions (2026-12-07): GARbro `ArcFormats/CatSystem/ArcINT.cs`, `ImageHG3.cs` and `ArcHG3.cs` are MIT-licensed archive/image format references. Copyright (C) 2014-2017 by morkt; the MIT permission and disclaimer above apply. The Blowfish implementation is independent; its initial constants were generated from the hexadecimal fractional digits of pi. GARbro's separately licensed Blowfish implementation is not included. PE resources are read statically; no game EXE/DLL, Python, OpenSSL provider or decoder download is required at application runtime.

Native BGI BSE additions (2026-12-08): GARbro `ArcFormats/Ethornell/ArcBGI.cs` is the MIT reference for BSE 1.0/1.1 header decoding. Copyright (C) 2014–2015 by morkt; the MIT permission and disclaimer above apply. Original game programs are read as bounded data; no native executable or external engine/runtime is fetched or executed.
