$ErrorActionPreference = 'Stop'

$packageArgs = @{
  packageName    = $env:ChocolateyPackageName
  fileType       = 'exe'
  url64bit       = 'https://github.com/mnardit/beetroot-releases/releases/download/v1.6.8/Beetroot_1.6.8_x64-setup.exe'
  softwareName   = 'Beetroot*'
  checksum64     = '83994fe32d4485e3eb482b1d37d466f304d0223d6660db87221ed775e6d6c0d9'
  checksumType64 = 'sha256'
  silentArgs     = '/S /ALLUSERS'
  validExitCodes = @(0)
}

Install-ChocolateyPackage @packageArgs
