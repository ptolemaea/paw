/* The engine in the browser runs on one thread: tests/cpu1_host.c asks for a second one only with CORES=2 */
#pragma once
typedef int pthread_t, pthread_mutex_t, pthread_cond_t;
#define pthread_mutex_lock(m) ((void)(m))
#define pthread_mutex_unlock(m) ((void)(m))
#define pthread_mutex_init(m, a) ((void)(m))
#define pthread_cond_init(c, a) ((void)(c))
#define pthread_cond_signal(c) ((void)(c))
#define pthread_cond_wait(c, m) ((void)(c))
#define pthread_create(t, a, f, p) ((void)(t), (void)(f))
