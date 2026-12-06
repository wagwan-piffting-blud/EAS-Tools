/* Failing stand-ins for libsndfile and PortAudio (see stubs/sndfile.h and stubs/portaudio.h). */
#include <stddef.h>
#include "sndfile.h"
#include "portaudio.h"

SNDFILE *sf_open(const char *path, int mode, SF_INFO *sfinfo) { (void)path; (void)mode; (void)sfinfo; return NULL; }
int sf_close(SNDFILE *sndfile) { (void)sndfile; return 0; }
int sf_error(SNDFILE *sndfile) { (void)sndfile; return 1; }
const char *sf_strerror(SNDFILE *sndfile) { (void)sndfile; return "sound files are not available in EAS Tools"; }
const char *sf_error_number(int errnum) { (void)errnum; return "sound files are not available in EAS Tools"; }
int sf_command(SNDFILE *sndfile, int command, void *data, int datasize) { (void)sndfile; (void)command; (void)data; (void)datasize; return 0; }
sf_count_t sf_seek(SNDFILE *sndfile, sf_count_t frames, int whence) { (void)sndfile; (void)frames; (void)whence; return -1; }
sf_count_t sf_readf_float(SNDFILE *sndfile, float *ptr, sf_count_t frames) { (void)sndfile; (void)ptr; (void)frames; return 0; }
sf_count_t sf_writef_float(SNDFILE *sndfile, const float *ptr, sf_count_t frames) { (void)sndfile; (void)ptr; (void)frames; return 0; }

PaError Pa_Initialize(void) { return paNotInitialized; }
PaError Pa_Terminate(void) { return paNoError; }
const char *Pa_GetErrorText(PaError errorCode) { (void)errorCode; return "audio playback is not available in EAS Tools"; }
PaDeviceIndex Pa_GetDeviceCount(void) { return 0; }
PaDeviceIndex Pa_GetDefaultOutputDevice(void) { return paNoDevice; }
const PaDeviceInfo *Pa_GetDeviceInfo(PaDeviceIndex device) { (void)device; return NULL; }
const PaHostApiInfo *Pa_GetHostApiInfo(PaHostApiIndex hostApi) { (void)hostApi; return NULL; }
PaError Pa_OpenStream(PaStream **stream, const PaStreamParameters *inputParameters,
                      const PaStreamParameters *outputParameters, double sampleRate,
                      unsigned long framesPerBuffer, PaStreamFlags streamFlags, void *streamCallback,
                      void *userData)
{
    (void)stream; (void)inputParameters; (void)outputParameters; (void)sampleRate;
    (void)framesPerBuffer; (void)streamFlags; (void)streamCallback; (void)userData;
    return paNotInitialized;
}
PaError Pa_StartStream(PaStream *stream) { (void)stream; return paNotInitialized; }
PaError Pa_StopStream(PaStream *stream) { (void)stream; return paNoError; }
PaError Pa_CloseStream(PaStream *stream) { (void)stream; return paNoError; }
PaError Pa_WriteStream(PaStream *stream, const void *buffer, unsigned long frames) { (void)stream; (void)buffer; (void)frames; return paNotInitialized; }
