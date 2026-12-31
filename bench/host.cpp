// Optional macOS host for a locally installed CoreCLR and Roslyn compiler
// when the dotnet SDK executable is unavailable.
#include <dlfcn.h>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <vector>
namespace fs=std::filesystem;

int main(int argc,char **argv) {
    if (argc<2) return 1;
    std::string dir,tpa;
    std::ifstream config(fs::absolute(argv[0]).parent_path()/"runtime.path");
    if (!std::getline(config,dir)) return 1;
    auto runtime=dlopen((dir+"/libcoreclr.dylib").c_str(),RTLD_NOW|RTLD_LOCAL);
    if (!runtime) { std::cerr<<dlerror(); return 1; }
    using Init=int(*)(const char*,const char*,int,const char**,const char**,void**,unsigned*);
    using Execute=int(*)(void*,unsigned,int,const char**,const char*,unsigned*);
    auto init=reinterpret_cast<Init>(dlsym(runtime,"coreclr_initialize"));
    auto run=reinterpret_cast<Execute>(dlsym(runtime,"coreclr_execute_assembly"));
    if (!init || !run) return 1;
    for (auto &entry : fs::directory_iterator(dir))
        if (entry.path().extension()==".dll") tpa+=entry.path().string()+":";
    auto file=fs::absolute(argv[1]);
    std::string path=file.parent_path().string()+":"+dir;
    const char *keys[]={"TRUSTED_PLATFORM_ASSEMBLIES","APP_PATHS","NATIVE_DLL_SEARCH_DIRECTORIES"};
    const char *values[]={tpa.c_str(),path.c_str(),path.c_str()};
    void *host;
    unsigned domain,code;
    int rc=init(fs::absolute(argv[0]).c_str(),"arena",3,keys,values,&host,&domain);
    if (rc) return 1;
    std::vector<const char *> args(argv+2,argv+argc);
    rc=run(host,domain,argc-2,args.data(),file.c_str(),&code);
    return rc ? 1 : int(code);
}
