#include <vector>
int main() {
    std::vector<std::vector<long long>> a = {{-12, 0, 9007199254740993LL}, {8}, {}}; // a：不等长表
    int i = 0, j = 1; // i：行，j：列
    a[i][j] = a[i][j];
    a[1].resize(251);
    a[1].resize(1);
    return 0;
}
