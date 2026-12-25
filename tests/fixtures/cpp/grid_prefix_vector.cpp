#include <vector>
int main() {
    std::vector<int> a = {6, 1, 3, 9}, b = {6, 0, 0, 0}; // a：原序列，b：前缀和
    for (int j = 1; j < 4; j++) { // j：当前下标
        b[j] = b[j-1] + a[j];
    }
    return 0;
}
