#include <vector>
int main() {
    std::vector<std::vector<int>> a = {{4, 0, 7}, {8}, {}}; // a：不等长的表
    int i = 1, j = 2; // i：行号，j：列号
    a[i].resize(301);
    a[i][j] = a[0][j];
    a[i].resize(1);
    a.clear();
    return 0;
}
