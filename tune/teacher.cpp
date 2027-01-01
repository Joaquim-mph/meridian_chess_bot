// Produce search targets with the frozen third revision. Workers own
// whole games, so sharing history between samples never depends on scheduling.
#include "search.hpp"
#include "archive.hpp"
#include <thread>
using namespace chess;

struct Position {
    Board board;
    int score=0;
};

int main() {
    std::vector<std::vector<Position>> games;
    int index=0;
    readGames([&](const Board &b,float,bool validation,int game) {
        if (validation || index++%5) return;
        games.resize(game+1);
        games.back().push_back({b});
    });
    std::atomic<size_t> next{0};
    auto worker=[&] {
        auto teacher=std::make_unique<Search>(2);
        for (;;) {
            size_t i=next++;
            if (i>=games.size()) return;
            teacher->clear();
            for (auto &p : games[i]) {
                auto r=teacher->think(p.board,{},Limits{5000});
                p.score=p.board.side ? -r.score : r.score;
            }
            if (!(i%500)) std::cerr << i << " games\n";
        }
    };
    std::thread a(worker),b(worker);
    worker();
    a.join();
    b.join();
    for (auto &game : games)
        for (auto &p : game) std::cout << p.board.key << ' ' << p.score << '\n';
}
