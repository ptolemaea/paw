#pragma once
static inline int fork(void) { return -1; }
static inline int pipe(int *f) { (void)f; return -1; }
static inline int waitpid(int p, int *s, int o) { (void)p; (void)s; (void)o; return -1; }
#define WIFEXITED(s) 0
#define WEXITSTATUS(s) 1
#define WIFSIGNALED(s) 0
#define WTERMSIG(s) 0
