// A esteira so fala Makefile: registry, tag e namespace sao resolvidos la.
pipeline {
  agent any
  options { timestamps(); disableConcurrentBuilds() }
  stages {
    stage('Scan') {
      // O cache do banco do trivy e compartilhado entre builds; dois scans
      // simultaneos baixando/abrindo o banco derrubam o trivy (SIGBUS).
      steps { sh 'mkdir -p "$HOME/.cache" && flock "$HOME/.cache/trivy.lock" make scan' }
    }
    stage('Install') { steps { sh 'make install' } }
    stage('Test')    { steps { sh 'make test' } }
    stage('Build')   { steps { sh 'make build' } }
    stage('Image') {
      when { branch 'main' }
      steps { sh 'make image' }
    }
    stage('Push') {
      // Sem registry configurado no Jenkins nao ha para onde publicar.
      when { allOf { branch 'main'; expression { env.IMAGE_REGISTRY != null && env.IMAGE_REGISTRY.trim() != '' } } }
      steps { sh 'make push' }
    }
    stage('Deploy') {
      // So existe quando o Jenkins roda dentro do Minikube (no compose nao ha cluster).
      when { allOf { branch 'main'; expression { env.DEPLOY_NAMESPACE != null && env.DEPLOY_NAMESPACE.trim() != '' } } }
      steps { sh 'make deploy' }
    }
  }
  post { always { deleteDir() } }
}
