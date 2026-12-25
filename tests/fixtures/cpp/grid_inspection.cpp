#include <vector>
int main() {
    std::vector<std::vector<long long>> a = {{-12, 0, 9007199254740993LL}, {8}, {}}; // a：不等长表
    int i = 0, j = 1; // i：行，j：列
    a[i][j] = a[i][j];
    a[1].resize(251);
    a[1].resize(1);
    std::vector<int> b(50); // b：同值序列
    int k = 25; // k：待定位的下标
    b[26] = 0;
    b.resize(1);
    b.resize(50);
    return 0;
}
