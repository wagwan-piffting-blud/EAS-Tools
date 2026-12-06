/* The browser side of Audacity's nyx interface: audio comes in and goes out through JS callbacks
 * on the module (nyqGetAudio / nyqPutAudio), and Nyquist's printed output through nyqOutput.
 * assets/js/nyquist-host.js drives these the way Audacity 2.4.2's NyquistEffect::ProcessOne does. */
#include <emscripten.h>
#include "xlisp.h"
#include "nyx.h"

/* The functions Audacity 2.4.2 adds to XLisp before the first nyx_init (Nyquist.cpp,
 * RegisterFunctions). The runtime's init.lsp needs _ to exist. There are no translation
 * catalogues here, so each returns its English text; AUD-DO cannot drive an Audacity project
 * and answers the way a failed scripting command does. */
static LVAL eas_gettext(void)
{
    LVAL s = xlgastring();
    xllastarg();
    return cvstring((char *)getstring(s));
}

static LVAL eas_gettextc(void)
{
    LVAL s = xlgastring();
    xlgastring();
    xllastarg();
    return cvstring((char *)getstring(s));
}

static LVAL eas_ngettext(void)
{
    LVAL one = xlgastring();
    LVAL many = xlgastring();
    FIXTYPE n = getfixnum(xlgafixnum());
    xllastarg();
    return cvstring((char *)getstring(n == 1 ? one : many));
}

static LVAL eas_ngettextc(void)
{
    LVAL one = xlgastring();
    LVAL many = xlgastring();
    FIXTYPE n = getfixnum(xlgafixnum());
    xlgastring();
    xllastarg();
    return cvstring((char *)getstring(n == 1 ? one : many));
}

static LVAL eas_aud_do(void)
{
    xlgastring();
    xllastarg();
    return cons(cvstring("AUD-DO is not available outside Audacity"), NIL);
}

static void register_functions(void)
{
    static int done = 0;
    static const FUNDEF functions[] = {
        { "_", SUBR, eas_gettext },
        { "_C", SUBR, eas_gettextc },
        { "NGETTEXT", SUBR, eas_ngettext },
        { "NGETTEXTC", SUBR, eas_ngettextc },
        { "AUD-DO", SUBR, eas_aud_do },
    };
    if (done) return;
    done = 1;
    xlbindfunctions(functions, sizeof(functions) / sizeof(functions[0]));
}

EM_JS(int, js_get_audio, (float *buffer, int channel, long start, long len, long totlen), {
    return Module.nyqGetAudio(buffer, channel, start, len, totlen);
});

EM_JS(int, js_put_audio, (float *buffer, int channel, long start, long len, long totlen), {
    return Module.nyqPutAudio(buffer, channel, start, len, totlen);
});

EM_JS(void, js_output, (int c), {
    if (Module.nyqOutput) Module.nyqOutput(c);
});

EM_JS(int, js_os, (void), {
    return Module.nyqShouldStop && Module.nyqShouldStop() ? 1 : 0;
});

static int get_callback(float *buffer, int channel, long start, long len, long totlen, void *userdata)
{
    (void)userdata;
    return js_get_audio(buffer, channel, start, len, totlen);
}

static int put_callback(float *buffer, int channel, long start, long len, long totlen, void *userdata)
{
    (void)userdata;
    return js_put_audio(buffer, channel, start, len, totlen);
}

static void output_callback(int c, void *userdata)
{
    (void)userdata;
    js_output(c);
}

/* nyx_stop unwinds through code that polls this callback again, so a stop is only asked for once
 * per run (Audacity clears mStop before calling nyx_stop for the same reason) */
static int stopping = 0;

static void os_callback(void *userdata)
{
    (void)userdata;
    if (!stopping && js_os()) {
        stopping = 1;
        nyx_stop();
    }
}

EMSCRIPTEN_KEEPALIVE void nyq_begin(void)
{
    stopping = 0;
    register_functions();
    nyx_init();
    nyx_set_os_callback(os_callback, 0);
    nyx_capture_output(output_callback, 0);
}

EMSCRIPTEN_KEEPALIVE void nyq_end(void)
{
    nyx_capture_output(0, 0);
    nyx_set_os_callback(0, 0);
    nyx_cleanup();
}

EMSCRIPTEN_KEEPALIVE void nyq_set_input(int channels, long len, double rate)
{
    nyx_set_input_audio(get_callback, 0, channels, len, rate);
}

EMSCRIPTEN_KEEPALIVE int nyq_get_audio(void)
{
    return nyx_get_audio(put_callback, 0);
}

EMSCRIPTEN_KEEPALIVE double nyq_label_time(unsigned int index, int end)
{
    double start_time = 0, end_time = 0;
    const char *label = 0;
    nyx_get_label(index, &start_time, &end_time, &label);
    return end ? end_time : start_time;
}

EMSCRIPTEN_KEEPALIVE const char *nyq_label_text(unsigned int index)
{
    double start_time = 0, end_time = 0;
    const char *label = 0;
    nyx_get_label(index, &start_time, &end_time, &label);
    return label;
}
