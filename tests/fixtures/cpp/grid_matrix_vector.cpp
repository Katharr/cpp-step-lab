#include <vector>
void f(int &x) { // x：要更新的元素
    x = 9;
}
int main() {
    std::vector<std::vector<int>> a = {{4, 0, 7}, {1, 8, 8}}; // a：按列求和的矩阵
    int i = 1, j = 2; // i：行号，j：列号
    int s = 0; // s：列和
    a[i][j] = a[i][j-1];
    j++;
    j = 2;
    for (i = 0; i < 2; i++) {
        s += a[i][j];
    }
    f(a[1][2]);
    return 0;
}
