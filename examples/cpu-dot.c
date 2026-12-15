/* Freestanding RV32IM example. The return value is visible in x10. */
static volatile int a[] = {2, 3, -2, 4};
static volatile int b[] = {4, 5, 7, 3};
static volatile int count = 4;
static volatile int divisor = 3;
static volatile int result;

int main(void) {
    int sum = 0;
    for (int i = 0; i < count; ++i)
        sum += a[i] * b[i];
    result = sum / divisor;
    return result;  /* (8 + 15 - 14 + 12) / 3 = 7 */
}
