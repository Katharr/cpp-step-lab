#include <vector>
int main() {
    int a[3][3] = {}; // a：矩阵
    std::vector<int> b(3); // b：列和
    int i = 2, j = 1; // i：列号，j：行号
    b[i] += a[j][i-1];
    a[i][i] = 0;
    int s = a[j][b[i]]; // s：间接访问的值
    j++;
    return s;
}
