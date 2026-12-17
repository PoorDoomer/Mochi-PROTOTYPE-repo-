// SPDX-License-Identifier: MIT
#include <jni.h>
#include <string.h>
#include "_cgo_export.h"

JNIEXPORT jbyteArray JNICALL Java_org_mochi_mobile_StreamNative_startBytes(JNIEnv *env, jclass klass, jstring hash, jlong request) {
    const char *input = (*env)->GetStringUTFChars(env, hash, NULL);
    if (input == NULL) return NULL;
    char *result = MochiStartRequest((char *)input, (unsigned long long)request);
    (*env)->ReleaseStringUTFChars(env, hash, input);
    // JSON is UTF-8, not JNI's modified UTF-8. Preserve non-BMP filenames.
    size_t size = strlen(result);
    jbyteArray output = (*env)->NewByteArray(env, (jsize)size);
    if (output != NULL) (*env)->SetByteArrayRegion(env, output, 0, (jsize)size, (jbyte *)result);
    MochiFree(result);
    return output;
}
JNIEXPORT void JNICALL Java_org_mochi_mobile_StreamNative_stop(JNIEnv *env, jclass klass, jlong request) {
    MochiStopRequest((unsigned long long)request);
}
JNIEXPORT jlong JNICALL Java_org_mochi_mobile_StreamNative_nextRequest(JNIEnv *env, jclass klass) {return (jlong)MochiNextRequest();}
