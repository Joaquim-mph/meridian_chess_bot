#include "board.hpp"
#include <iostream>

using namespace chess;

int main() {
    std::string line;
    int games=0,plies=0;
    while (std::getline(std::cin,line)) {
        if (line.empty() || line[0]=='#') continue;
        Board b;
        b.load(Start);
        std::istringstream in(line);
        std::string id,side,result,reason,text;
        in>>id>>side>>result>>reason;
        int ply=0;
        std::vector<Bits> history;
        while (in>>text) {
            auto m=b.parse(text);
            history.push_back(b.key);
            if (!m || !b.play(m)) {
                std::cerr << id << "/" << side << " illegal ply " << ply+1 << " " << text << std::endl;
                return 1;
            }
            ++ply;
        }
        bool mate=reason=="WhiteIsMated" || reason=="BlackIsMated";
        if ((mate && (!b.check() || b.hasMove() || (b.side==White)!=(reason=="WhiteIsMated"))) ||
            (reason=="Repetition" && std::count(history.begin(),history.end(),b.key)<2) ||
            (reason=="FiftyMoveRule" && b.halfmove<100) ||
            (reason=="Stalemate" && (b.check() || b.hasMove())) ||
            (reason=="InsufficientMaterial" && !b.insufficient()) ||
            (reason=="DrawByArbiter" && ply!=400)) {
            std::cerr << id << "/" << side << " incorrect " << reason << std::endl;
            return 1;
        }
        ++games;
        plies+=ply;
    }
    std::cout << games << " games " << plies << " plies verified\n";
    return games==0;
}
