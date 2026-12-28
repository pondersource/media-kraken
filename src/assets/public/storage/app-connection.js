window.ponderStorage=PonderSourceModules.connectApp(PonderSourceModules.Movies,{
 RemoteStorage,Widget,apiKeys:{
 googledrive:'682507954614-erhifm4fj4dt7ft6duto0smcp54fmi6i.apps.googleusercontent.com',
 dropbox:'gaezgoax9khjilj',
 onedrive:'580dcb92-f05e-4ec9-ac33-48f005b8bd01'
 }});
// The app also works without storage, so keep the widget out of the way until somebody opens it.
window.ponderStorage.widget.leaveOpen=false;
window.ponderStorage.widget.skipInitial=false;
window.ponderStorage.widget.close();
