#include <vector>
int main() {
    std::vector<std::vector<int>> a(30, std::vector<int>(101)); // a：宽矩阵
    int i = 0, j = 1; // i：行号，j：列号
    a[29][99] = a[i][j];
    j = 67;
    a[29][99] = a[i][j];
    return 0;
}
