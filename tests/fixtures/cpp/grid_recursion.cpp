#include <vector>
int i = 0; // i：同名全局变量
int f(int i) { // i：递归层数
    std::vector<std::vector<int>> a(3, std::vector<int>(3)); // a：本层表格
    int j = 1; // j：列号
    if (i > 0) {
        a[i][j] = f(i - 1);
    }
    return a[i][j];
}
int main() {
    return f(2);
}
